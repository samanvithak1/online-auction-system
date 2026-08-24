const fs = require('fs');
const path = require('path');
const { Document, Packer, Paragraph, TextRun, HeadingLevel, AlignmentType } = require('docx');

const mdPath = path.join(__dirname, '../../DESIGN_DOCUMENT.md');
const mdContent = fs.readFileSync(mdPath, 'utf8');

const lines = mdContent.split('\n');
const children = [];

lines.forEach((line) => {
  const trimmed = line.trim();
  if (!trimmed) {
    children.push(new Paragraph({ text: '' }));
    return;
  }

  if (trimmed.startsWith('# ')) {
    children.push(
      new Paragraph({
        text: trimmed.replace('# ', ''),
        heading: HeadingLevel.TITLE,
        alignment: AlignmentType.CENTER,
      })
    );
  } else if (trimmed.startsWith('## ')) {
    children.push(
      new Paragraph({
        text: trimmed.replace('## ', ''),
        heading: HeadingLevel.HEADING_1,
      })
    );
  } else if (trimmed.startsWith('### ')) {
    children.push(
      new Paragraph({
        text: trimmed.replace('### ', ''),
        heading: HeadingLevel.HEADING_2,
      })
    );
  } else if (trimmed.startsWith('- ')) {
    children.push(
      new Paragraph({
        text: trimmed.replace('- ', '• '),
        bullet: { level: 0 },
      })
    );
  } else {
    children.push(
      new Paragraph({
        children: [
          new TextRun({
            text: trimmed.replace(/\*\*/g, '').replace(/`/g, ''),
            font: 'Calibri',
            size: 22,
          }),
        ],
      })
    );
  }
});

const doc = new Document({
  sections: [
    {
      properties: {},
      children,
    },
  ],
});

Packer.toBuffer(doc).then((buffer) => {
  const outputPath = path.join(__dirname, '../../DESIGN_DOCUMENT.docx');
  fs.writeFileSync(outputPath, buffer);
  console.log('Successfully generated Word document:', outputPath);
});
