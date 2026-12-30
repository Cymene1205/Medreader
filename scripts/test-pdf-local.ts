import assert from "node:assert/strict";
import { mkdtemp, copyFile, readFile, writeFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { pdfDigest, storedPdfMatches } from "../src/lib/pdf-digest";
import { hasPdfHeader } from "../src/lib/pdf-upload";
import { pdfPageImage } from "../src/lib/pdf-page-image";
import { parseLocalPdf } from "../src/lib/pdf-local";
import { extractFiguresFromBlocks } from "../src/lib/extract-figures";
import { extractCitations } from "../src/lib/align-citations";
import { figureLegend } from "../src/lib/reader-layout";

// Self-contained PDF with two independent vector figures on a page. No API,
// credentials, fixture download or real library database required.
function fixture(stream: string) {
  const objects = [
    "<< /Type /Catalog /Pages 2 0 R >>",
    "<< /Type /Pages /Kids [3 0 R] /Count 1 >>",
    "<< /Type /Page /Parent 2 0 R /MediaBox [0 0 600 800] /Resources << /Font << /F1 4 0 R >> >> /Contents 5 0 R >>",
    "<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>",
    "<< /Length " + stream.length + " >>\nstream\n" + stream + "\nendstream",
  ];
  let pdf = "%PDF-1.4\n";
  const records = ["0000000000 65535 f "];
  objects.forEach((obj, i) => {
    records.push(String(pdf.length).padStart(10, "0") + " 00000 n ");
    pdf += i + 1 + " 0 obj\n" + obj + "\nendobj\n";
  });
  return Buffer.from(
    pdf +
      "xref\n0 6\n" +
      records.join("\n") +
      "\ntrailer\n<< /Root 1 0 R /Size 6 >>\nstartxref\n" +
      pdf.length +
      "\n%%EOF\n",
  );
}
async function checkLayout(dir: string) {
  assert(figureLegend.test("图 3：随访结果"));
  assert(!figureLegend.test("Figure 2 shows the differences."));
  assert(!figureLegend.test("Fig. 7g–k). The next sentence."));
  assert(!figureLegend.test("Fig. 12j–m). In the failing hearts."));
  const file = join(dir, "example.pdf");
  const text = (y: number, s: string) => "BT /F1 12 Tf 50 " + y + " Td (" + s + ") Tj ET";
  await writeFile(
    file,
    fixture(
      [
        text(747, "Methods"),
        "0 0 1 rg 60 520 480 160 re f 0 g",
        text(490, "Fig. 1 | A study with Supplementary Figure S1."),
        "1 0 0 rg 60 270 480 140 re f 0 g",
        text(230, "Figure 2: Results of the second experiment."),
        text(194, "Figure 2 shows an increase."),
      ].join("\n"),
    ),
  );
  const bytes = await readFile(file);
  const digest = pdfDigest(bytes);
  assert(await storedPdfMatches(file, bytes.length, digest));
  assert(!(await storedPdfMatches(file, bytes.length + 1, digest)));
  assert(!(await storedPdfMatches(file, bytes.length, pdfDigest(Buffer.alloc(bytes.length)))));
  assert(!(await storedPdfMatches(join(dir, "missing.pdf"), bytes.length, digest)));
  console.log("PASS: library copy verification detects missing, truncated and replaced PDFs");
  const r = await parseLocalPdf(file);
  const cards = extractFiguresFromBlocks(r.blocks, r.imagesDir);
  assert.deepEqual(
    cards.map((c) => c.label),
    ["Figure 1", "Figure 2"],
  );
  assert.notEqual(cards[0].imagePath, cards[1].imagePath);
  assert.equal(r.blocks.filter((b) => b.image_kind === "crop").length, 2);
  assert.ok(r.blocks.some((b) => b.text_level && b.text === "Methods"));
  assert.ok(r.blocks.some((b) => b.text?.includes("Figure 2 shows")));
  await writeFile(file, fixture(text(735, "Fig. 3 | No reliable boundary above this caption.")));
  assert.equal((await parseLocalPdf(file)).blocks[0].image_kind, "page");
  await writeFile(file, fixture("0.5 g 10 10 300 300 re f"));
  const scan = await parseLocalPdf(file);
  assert.equal(scan.markdown, "");
  assert.match(scan.message, /OCR/);
  assert.equal(scan.blocks[0].image_kind, "page");
  assert.equal(extractFiguresFromBlocks(scan.blocks, scan.imagesDir).length, 0);
  const old = extractFiguresFromBlocks(
    [
      {
        type: "image",
        page_idx: 2,
        img_path: "images/old.png",
        image_caption: ["Figure 1. This previous caption should remain accessible."],
      },
    ],
    dir,
  );
  assert.equal(old[0].imagePath, join(dir, "old.png"));
  assert.equal(extractCitations("## 第 4 页\n\nSee Fig. 2a.")[0].pageIndex, 4);
  assert.equal(extractCitations("[Page 5]\n\nSee Fig. 2a.")[0].pageIndex, 5);
  console.log("PASS: headings, two figures, page fallback, image-only PDF, legacy figures and page citations");
}
async function main() {
  const source = process.argv[2];

  const dir = await mkdtemp(join(tmpdir(), "medreader-local-pdf-"));
  try {
    await checkLayout(dir);
    if (!source) return;
    const file = join(dir, "paper.pdf");
    await copyFile(source, file);
    const result = await parseLocalPdf(file);
    assert.ok(result.markdown.trim());
    assert.ok(result.pageCount > 0);
    const bytes = await readFile(file);
    assert.equal(hasPdfHeader(Buffer.from("<html>Login required</html>")), false);
    assert.equal(hasPdfHeader(bytes), true);
    const preview = await pdfPageImage(bytes, 1);
    assert.ok(preview);
    assert.equal(preview.pages, result.pageCount);
    assert.equal(preview.png.subarray(0, 8).toString("hex"), "89504e470d0a1a0a");
    assert.ok(preview.png.readUInt32BE(16) <= 1440);
    assert.ok(preview.png.readUInt32BE(20) <= 2048);
    assert.equal(await pdfPageImage(bytes, result.pageCount + 1), null);
    const figures = extractFiguresFromBlocks(result.blocks, result.imagesDir);
    if (process.argv[3]) assert.equal(figures.length, Number(process.argv[3]));
    for (const figure of figures) {
      assert.ok(figure.imagePath);
      const png = await readFile(figure.imagePath!);
      assert.equal(png.subarray(0, 8).toString("hex"), "89504e470d0a1a0a");
      assert.ok(png.readUInt32BE(16) > 80);
      assert.ok(png.readUInt32BE(20) > 70);
      const block = result.blocks.find((b) => b.image_caption?.[0] === figure.caption);
      assert.ok(block && block.page_idx === figure.pageIndex - 1);
      if (process.argv[4] === "--crops") {
        assert.equal(block.image_kind, "crop");
        assert.ok(block.bbox && block.bbox[3] - block.bbox[1] < 1);
      }
    }
    console.log("PASS: local PDF text, figure labels, PNG renders", figures.length);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
}
main().catch((e) => {
  console.error(e);
  process.exitCode = 1;
});
