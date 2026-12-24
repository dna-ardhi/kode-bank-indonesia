import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { getDocument } from "pdfjs-dist/legacy/build/pdf.mjs";
import { BIC, groupLines, type Participant, type ParticipantList, pageItems } from "../lib/pdf-table.ts";

const HEADER = "No | BIC Peserta | Nama Peserta | Nama Singkat";

/**
 * Parses BI's SKNBI list (No | BIC | Nama | Nama Singkat, header on page 1 only, since the Nov 2026
 * edition). Strict on purpose: any layout surprise throws. The file has no service columns, so
 * `services` is empty, and no edition date, so `as_of` is the PDF's creation date.
 * Use it for membership by BIC only: the previous edition's names did not match its BICs.
 */
export async function parseSknbi(pdf: Uint8Array): Promise<ParticipantList> {
  // pdfjs takes ownership of (and may detach) the buffer, so hand it a copy.
  const task = getDocument({ data: new Uint8Array(pdf), verbosity: 0 });
  const doc = await task.promise;
  const rows: Participant[] = [];
  const seen = new Set<string>();

  try {
    const { info } = await doc.getMetadata();
    const created = String((info as { CreationDate?: string }).CreationDate).match(
      /^D:(\d{4})(\d{2})(\d{2})/,
    );
    if (!created) throw new Error("PDF has no creation date");

    for (let p = 1; p <= doc.numPages; p++) {
      const lines = groupLines(await pageItems(await doc.getPage(p)));
      if (p === 1) {
        const header = lines
          .shift()
          ?.map((i) => i.s)
          .join(" | ");
        if (header !== HEADER) throw new Error(`page 1: expected header "${HEADER}", found "${header}"`);
      }
      for (const line of lines) {
        const [no, bic, name] = line.map((i) => i.s);
        if (line.length !== 4 || !/^\d+$/.test(no) || !BIC.test(bic))
          throw new Error(`page ${p}: unexpected line "${line.map((i) => i.s).join(" ")}"`);
        if (Number(no) !== rows.length + 1)
          throw new Error(`page ${p}: row number ${no} out of sequence (expected ${rows.length + 1})`);
        if (seen.has(bic)) throw new Error(`duplicate BIC ${bic}`);
        seen.add(bic);
        rows.push({ bic, name: name.replace(/\s+/g, " "), services: [] });
      }
    }
    if (rows.length === 0) throw new Error("no participant rows found");
    return { as_of: created.slice(1).join("-"), rows };
  } finally {
    await task.destroy();
  }
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const file = process.argv[2] ?? "sources/raw/sknbi.pdf";
  console.log(JSON.stringify(await parseSknbi(readFileSync(file)), null, 2));
}
