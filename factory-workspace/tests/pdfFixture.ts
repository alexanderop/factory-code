// A small, deterministic PDF with searchable text split across font changes.
export function manual(count = 12) {
  const pages = Array.from({ length: count }, (_, i) => 5 + 2 * i);

  const objects = [
    "<< /Type /Catalog /Pages 2 0 R >>",
    "<< /Type /Pages /Count " +
      pages.length +
      " /Kids [" +
      pages.map((id) => id + " 0 R").join(" ") +
      "] >>",
    "<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>",
    "<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold >>",
  ];

  for (const [i, id] of pages.entries()) {
    const content =
      [
        "0.12 0.21 0.32 rg 0 655 540 65 re f",
        "BT 1 1 1 rg /F2 18 Tf 32 682 Td (Field guide     /     " +
          (i + 1) +
          ") Tj ET",
        "BT 0.12 0.21 0.32 rg /F1 23 Tf 32 590 Td (Chapter " +
          (i + 1) +
          ") Tj ET",
        i === 1 || i === 8
          ? "BT /F1 16 Tf 32 545 Td (Solar) Tj /F2 16 Tf (wind) Tj ET"
          : "",
        "BT /F1 14 Tf 32 506 Td (North coast trail) Tj ET",
      ].join("\n") + "\n";

    objects.push(
      "<< /Type /Page /Parent 2 0 R /MediaBox [0 0 540 720] /Rotate " +
        (i === 8 ? 90 : 0) +
        " /Resources << /Font << /F1 3 0 R /F2 4 0 R >> >> /Contents " +
        (id + 1) +
        " 0 R >>",
      "<< /Length " + content.length + " >>\nstream\n" + content + "endstream",
    );
  }

  let pdf = "%PDF-1.6\n";
  const offsets = ["0000000000 65535 f "];

  for (const [i, object] of objects.entries()) {
    offsets.push(String(pdf.length).padStart(10, "0") + " 00000 n ");
    pdf += i + 1 + " 0 obj\n" + object + "\nendobj\n";
  }

  return Buffer.from(
    pdf +
      "xref\n0 " +
      offsets.length +
      "\n" +
      offsets.join("\n") +
      "\ntrailer\n<< /Size " +
      offsets.length +
      " /Root 1 0 R >>\nstartxref\n" +
      pdf.length +
      "\n%%EOF\n",
  );
}
