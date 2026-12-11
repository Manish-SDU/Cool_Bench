COOL-BENCH EDITABLE DIAGRAMS

Word: the figures in COOL_BENCH_Software_Report_Draft.docx are grouped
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
Default is black and white.
Set \diagramcolortrue before \CBApplyStyle for colour; dashed outlines and
lines still identify the external or unverified integration path in either
version. The draft values and unverified integration status require team
review before submission.
