export type Scene = 'ready' | 'temperature' | 'pressure' | 'waiting' | 'defrost' | 'response' | 'success' | 'repair';

const props: Partial<Record<Scene, string>> = {
  temperature: '<path d="M409 67a18 18 0 0 1 36 0v78a30 30 0 1 1-36 0Z" fill="#fffaf0"/><path d="M427 80v79" stroke="#e65336" stroke-width="10"/><circle cx="427" cy="169" r="16" fill="#e65336" stroke="none"/><path d="M445 87h13m-13 21h9m-9 21h13" stroke="#9d7853" stroke-width="4"/><path d="M415 71v57" stroke="#fff" stroke-width="5"/>',
  pressure: '<path d="M414 171v20h26v-20" fill="#dbb77d"/><circle cx="427" cy="121" r="56" fill="#f1c98b"/><circle cx="427" cy="121" r="45" fill="#fffaf0" stroke-width="3"/><path d="M394 133a35 35 0 0 1 66 0" fill="none" stroke="#85b7a2" stroke-width="8"/><path class="danffy-needle" d="m427 121 23-24" stroke="#d94b32" stroke-width="7"/><circle cx="427" cy="121" r="7" fill="#68472e" stroke="none"/><path d="M402 93l5 5m20-13v8m25 0-5 5" stroke-width="3"/>',
  waiting: '<rect x="414" y="49" width="25" height="17" rx="5" fill="#dfb679"/><path d="m464 72 9-9" stroke-width="10"/><circle cx="427" cy="126" r="57" fill="#e9bd7c"/><circle cx="427" cy="126" r="46" fill="#fffaf0" stroke-width="3"/><path d="M427 90v36l23 13" fill="none" stroke="#d94b32" stroke-width="7"/><circle cx="427" cy="126" r="6" fill="#68472e" stroke="none"/><path d="M427 164v-6m-37-32h7m60 0h7" stroke-width="3"/>',
  defrost: '<path d="m427 57 51 31v62l-51 31-51-31V88Z" fill="#e4f1f1" stroke="#547d81"/><g stroke="#547d81" stroke-width="5"><path d="M427 80v76m-33-57 66 38m-66 0 66-38M419 86l8 8 8-8m-16 64 8-8 8 8" fill="none"/></g><path d="M461 149c0-15 14-30 14-30s14 15 14 30a14 14 0 0 1-28 0Z" fill="#e98548" stroke="#9f542d"/>',
  response: '<rect x="357" y="64" width="137" height="114" rx="13" fill="#e3bb7e"/><rect x="367" y="74" width="117" height="88" rx="7" fill="#fffaf0" stroke-width="2"/><path d="M382 139h88m-88-24h88m-88-24h88" stroke="#e9dfcd" stroke-width="2"/><path d="m383 139 23-27 21 9 38-29" fill="none" stroke="#d94b32" stroke-width="7"/><circle cx="465" cy="92" r="5" fill="#d94b32" stroke="none"/><path d="M413 179v12h27v-12" fill="#dfb679"/>',
  success: '<rect x="378" y="62" width="99" height="123" rx="13" fill="#e5be83"/><rect x="387" y="73" width="81" height="100" rx="6" fill="#fffaf0" stroke-width="2"/><rect x="409" y="54" width="37" height="20" rx="7" fill="#e5be83"/><path class="danffy-check" pathLength="1" d="m400 105 8 8 14-16" fill="none" stroke="#438666" stroke-width="6"/><path class="danffy-check" pathLength="1" d="m400 140 8 8 14-16" fill="none" stroke="#438666" stroke-width="6"/><path d="M433 108h20m-20 34h20" stroke="#baac91" stroke-width="4"/><path d="m475 44 2-11m13 20 10-4" stroke="#dca45d" stroke-width="5"/>',
};

const descriptions: Record<Scene, string> = {
  ready: 'Danffy welcoming you',
  temperature: 'Danffy showing a thermometer',
  pressure: 'Danffy showing a pressure gauge',
  waiting: 'Danffy showing a stopwatch',
  defrost: 'Danffy showing a defrost diagram',
  response: 'Danffy showing the controller response',
  success: 'Danffy showing a completed checklist',
  repair: 'Danffy holding a wrench',
};

export function mascot(scene: Scene): string {
  const pose = scene === 'ready' ? 'wave' : scene === 'repair' ? 'wrench' : 'result';
  const prop = props[scene];
  // Replace only the board's screen, above the original fingers. Keep the pose intact.
  const artwork = prop ? `<svg viewBox="0 0 500 425" aria-hidden="true">
    <image href="${import.meta.env.BASE_URL}danffy/danffy-${pose}.png" width="500" height="425"/>
    <rect class="danffy-screen" x="355" y="75" width="129" height="111" rx="3" fill="#fffaf0"/>
    <svg class="danffy-instrument" x="359" y="77" width="121" height="105" viewBox="350 30 150 175">
      <g class="danffy-prop" stroke="#68472e" stroke-width="5" stroke-linecap="round" stroke-linejoin="round">${prop}</g>
    </svg>
  </svg>` : `<img src="${import.meta.env.BASE_URL}danffy/danffy-${pose}.png" alt="" width="500" height="425">`;
  return `<div class="danffy-scene" role="img" aria-label="${descriptions[scene]}" data-scene="${scene}">
    ${artwork}
  </div>`;
}
