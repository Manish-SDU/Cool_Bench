COOL-BENCH EDITABLE DIAGRAMS

Word: the figures in COOL_BENCH_Software_Report_Final.docx are grouped
Word drawing objects, not flattened images. Click a figure to select the
group, click a box to select it, then click its text to edit the label.
Save a copy before making changes.

LaTeX: upload this entire latex folder to the project. Compile
software_diagrams.tex from within the folder for a three-figure example.
The numbered .tex files contain editable TikZ nodes, labels and arrows.
To include one in an existing report, load graphicx and input the style file
in the preamble, call \CBApplyStyle, then include the figure, for example:

  \usepackage{graphicx}
  \input{latex/diagram_style.tex} % in the preamble
  \CBApplyStyle                  % in the preamble
  ...
  \noindent\resizebox{\linewidth}{!}{\input{latex/01_system_architecture.tex}}

Here latex is a folder beside the main document; adjust paths to suit.
The sequence diagram uses an actor, browser window, check sheet, server and
database symbols for the participants. Solid arrows show actions and dashed
arrows show responses. Samples and checkpoints repeat during a run.

The example uses strong blue to highlight the workflow, independent
calculation or run evidence. Amber with dashed outlines marks the external
or unverified controller path. Each figure includes a key. The dashed lines
and labels remain meaningful in grayscale.
The style file defaults to black and white. Set \diagramcolortrue before
\CBApplyStyle for colour, or use \diagramcolorfalse in the example for
monochrome. Draft values and integration status require team review.
