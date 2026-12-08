"""Fake Modbus TCP controller for testing the adapter. Test tool only, never the real device.

Answers read requests (function 3 and 4) from a small register table. Anything else,
including every write, is refused. Addresses outside the table return exception 2
(Illegal Data Address), the same reply your empty simulator gave for register 6000.

    python fake_controller_server.py                    # 127.0.0.1:5020
    python fake_controller_server.py --freeze-clock     # clock stops: heartbeat check should trip
    python fake_controller_server.py --word-order little

Test the adapter against it:  python adapter/marks_adapter.py --blocks --port 5020
Register addresses and the float layout follow the .mdf and are UNVERIFIED guesses.
Python standard library only, so it does not depend on your pymodbus version.
"""
import argparse
import socket
import struct
import threading
import time

CLOCK_ADDR = 6075            # two registers, a seconds counter (guess: the controller's RTC)
CLOCK_START = 1_000_000


def split32(value32, order):
    hi, lo = (value32 >> 16) & 0xFFFF, value32 & 0xFFFF
    return (hi, lo) if order == "big" else (lo, hi)


def f32_words(value, order):
    (raw,) = struct.unpack(">I", struct.pack(">f", value))
    return split32(raw, order)


def build_table(order):
    """Defined registers only. Everything else answers Illegal Data Address."""
    t = {}
    t[5001] = 99                                   # what the empty simulator returned
    for a in range(5002, 5008):                    # version block, zeros like the simulator
        t[a] = 0
    t[6050] = 1                                    # unit on/off status
    t[6051] = 0
    for addr, val in ((6052, 0.0), (6054, 23.45), (6056, 2.0), (6063, 40.0), (6067, 40.0),
                      (41000, 23.45), (41012, 40.0), (41014, 2.0)):
        t[addr], t[addr + 1] = f32_words(val, order)
    for a in (6058, 6059, 6060, 6061, 6062):       # alarm and valve status registers
        t[a] = 0
    for a in range(6064, 6075):                    # fill the gaps inside the 6050 block
        t.setdefault(a, 0)
    for a in range(41000, 41016):                  # I/O block: undefined slots read as 0
        t.setdefault(a, 0)
    t[CLOCK_ADDR], t[CLOCK_ADDR + 1] = 0, 0        # filled in live at read time
    return t


class Controller:
    def __init__(self, order, frozen):
        self.order, self.frozen = order, frozen
        self.table = build_table(order)
        self.started = time.monotonic()

    def read(self, addr, count):
        if not (1 <= count <= 125):
            return 3, None                         # Illegal Data Value
        regs = []
        for a in range(addr, addr + count):
            if a not in self.table:
                return 2, None                     # Illegal Data Address
            regs.append(self.table[a])
        clock = CLOCK_START + (0 if self.frozen else int(time.monotonic() - self.started))
        words = dict(zip((CLOCK_ADDR, CLOCK_ADDR + 1), split32(clock, self.order)))
        return 0, [words.get(addr + i, v) for i, v in enumerate(regs)]


def recv_exact(conn, n):
    data = b""
    while len(data) < n:
        chunk = conn.recv(n - len(data))
        if not chunk:
            raise ConnectionError("client closed")
        data += chunk
    return data


def handle(conn, controller):
    try:
        while True:
            tid, pid, length, unit = struct.unpack(">HHHB", recv_exact(conn, 7))
            body = recv_exact(conn, length - 1)
            func = body[0]
            if func in (3, 4) and len(body) == 5:
                addr, count = struct.unpack(">HH", body[1:5])
                code, regs = controller.read(addr, count)
                if code:
                    pdu = bytes([func | 0x80, code])
                else:
                    pdu = bytes([func, 2 * count]) + struct.pack(f">{count}H", *regs)
            else:
                pdu = bytes([func | 0x80, 1])      # Illegal Function: refuses every write
            conn.sendall(struct.pack(">HHHB", tid, 0, len(pdu) + 1, unit) + pdu)
    except (ConnectionError, struct.error, OSError):
        pass
    finally:
        conn.close()


def main():
    parser = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    parser.add_argument("--host", default="127.0.0.1")
    parser.add_argument("--port", type=int, default=5020)
    parser.add_argument("--word-order", choices=["big", "little"], default="big")
    parser.add_argument("--freeze-clock", action="store_true")
    args = parser.parse_args()

    controller = Controller(args.word_order, args.freeze_clock)
    server = socket.socket(socket.AF_INET, socket.SOCK_STREAM)
    server.setsockopt(socket.SOL_SOCKET, socket.SO_REUSEADDR, 1)
    server.bind((args.host, args.port))
    server.listen()
    print(f"Fake controller on {args.host}:{args.port} (word order {args.word_order}, "
          f"clock {'FROZEN' if args.freeze_clock else 'running'}). Ctrl+C to stop.", flush=True)
    while True:
        conn, _ = server.accept()
        threading.Thread(target=handle, args=(conn, controller), daemon=True).start()


if __name__ == "__main__":
    main()
