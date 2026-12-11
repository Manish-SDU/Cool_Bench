COOL-BENCH EDITABLE DIAGRAMS

Word: the figures in COOL_BENCH_Software_Report_Indexed.docx are grouped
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
The example uses restrained colour: blue highlights the workflow, independent
calculation or run evidence; dashed brown marks the external or unverified
controller path. These labels and dashed lines remain meaningful in grayscale.
The style file defaults to black and white. Set \diagramcolortrue before
\CBApplyStyle for colour, or use \diagramcolorfalse in the example for
monochrome. Draft values and integration status require team review.
