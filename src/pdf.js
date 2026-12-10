import * as pdfjs from 'pdfjs-dist';
import workerUrl from 'pdfjs-dist/build/pdf.worker.min.mjs?url';
import { PDFDocument, degrees } from 'pdf-lib';

pdfjs.GlobalWorkerOptions.workerSrc = workerUrl;

// Read only the first page for the card preview; PDF bytes never leave the browser.
export async function createThumbnail(file) {
  const bytes = await file.arrayBuffer();
  const pdf = await pdfjs.getDocument({ data: bytes }).promise;
  const pageCount = pdf.numPages;
  const page = await pdf.getPage(1);
  const viewport = page.getViewport({ scale: 0.58 });
  const canvas = document.createElement('canvas');
  const context = canvas.getContext('2d', { alpha: false });
  canvas.width = Math.ceil(viewport.width);
  canvas.height = Math.ceil(viewport.height);
  await page.render({ canvasContext: context, viewport }).promise;
  const thumbnail = canvas.toDataURL('image/jpeg', 0.82);
  await pdf.destroy();
  return { thumbnail, pageCount };
}

// pdf-lib retains the original vector content and applies the chosen rotation to each page.
export async function mergePdfs(items, onProgress) {
  const merged = await PDFDocument.create();
  for (let index = 0; index < items.length; index += 1) {
    const item = items[index];
    const source = await PDFDocument.load(await item.file.arrayBuffer());
    const pages = await merged.copyPages(source, source.getPageIndices());
    pages.forEach((page) => {
      if (item.rotation) page.setRotation(degrees((page.getRotation().angle + item.rotation) % 360));
      merged.addPage(page);
    });
    onProgress(Math.round(((index + 1) / items.length) * 100));
  }
  return merged.save();
}

async function renderCompressedPdf(file, quality, rotation, onProgress) {
  const sourceDocument = await PDFDocument.load(await file.arrayBuffer());
  const pdf = await pdfjs.getDocument({ data: await file.arrayBuffer() }).promise;
  const compressed = await PDFDocument.create();
  let hasAdjustableImages = false;

  try {
    for (let index = 0; index < pdf.numPages; index += 1) {
      const sourcePage = await pdf.getPage(index + 1);
      const operators = await sourcePage.getOperatorList();
      const pageHasImages = operators.fnArray.some((operation) => [
        pdfjs.OPS.paintImageXObject,
        pdfjs.OPS.paintInlineImageXObject,
        pdfjs.OPS.paintImageMaskXObject,
        pdfjs.OPS.paintImageMaskXObjectGroup,
        pdfjs.OPS.paintInlineImageXObjectGroup,
        pdfjs.OPS.paintImageXObjectRepeat,
      ].includes(operation));

      if (!pageHasImages) {
        const [copiedPage] = await compressed.copyPages(sourceDocument, [index]);
        if (rotation) copiedPage.setRotation(degrees((copiedPage.getRotation().angle + rotation) % 360));
        compressed.addPage(copiedPage);
        await sourcePage.cleanup();
        onProgress(index + 1, pdf.numPages);
        continue;
      }

      const pageRotation = (sourcePage.rotate + rotation) % 360;
      const pageViewport = sourcePage.getViewport({ scale: 1, rotation: pageRotation });
      const scale = Math.min(3.5, 4200 / Math.max(pageViewport.width, pageViewport.height));
      const viewport = sourcePage.getViewport({ scale, rotation: pageRotation });
      const textContent = await sourcePage.getTextContent();
      const textLength = textContent.items.reduce((length, item) => length + (item.str?.length || 0), 0);
      const mimeType = pageHasImages && textLength < 40 ? 'image/jpeg' : 'image/png';
      hasAdjustableImages = hasAdjustableImages || mimeType === 'image/jpeg';
      const canvas = document.createElement('canvas');
      const context = canvas.getContext('2d', { alpha: false });
      if (!context) throw new Error('Canvas 2D context is unavailable.');

      canvas.width = Math.ceil(viewport.width);
      canvas.height = Math.ceil(viewport.height);
      await sourcePage.render({ canvasContext: context, viewport }).promise;
      const imageBytes = await new Promise((resolve, reject) => {
        canvas.toBlob((blob) => {
          if (!blob) {
            reject(new Error('Could not encode the PDF page.'));
            return;
          }
          blob.arrayBuffer().then(resolve, reject);
        }, mimeType, quality);
      });

      // Keep vector/text-heavy pages lossless to avoid JPEG artifacts on glyphs and fine lines.
      const image = mimeType === 'image/jpeg'
        ? await compressed.embedJpg(imageBytes)
        : await compressed.embedPng(imageBytes);
      const page = compressed.addPage([pageViewport.width, pageViewport.height]);
      page.drawImage(image, { x: 0, y: 0, width: pageViewport.width, height: pageViewport.height });
      canvas.width = 0;
      canvas.height = 0;
      await sourcePage.cleanup();
      onProgress(index + 1, pdf.numPages);
    }

    return { bytes: await compressed.save(), hasAdjustableImages };
  } finally {
    await pdf.destroy();
  }
}

async function keepSmallerResult(file, result, rotation) {
  if (rotation || result.byteLength < file.size) return result;
  return new Uint8Array(await file.arrayBuffer());
}

export async function compressPdf(file, mode, percentage, rotation, onProgress) {
  if (mode === 'preserve') {
    const pdf = await PDFDocument.load(await file.arrayBuffer());
    if (rotation) {
      pdf.getPages().forEach((page) => {
        page.setRotation(degrees((page.getRotation().angle + rotation) % 360));
      });
    }
    return keepSmallerResult(file, await pdf.save({ useObjectStreams: true }), rotation);
  }

  if (mode === 'target') {
    const targetBytes = file.size * (1 - percentage / 100);
    const qualities = [0.96, 0.92, 0.88, 0.84, 0.8];
    let bestResult;

    for (let attempt = 0; attempt < qualities.length; attempt += 1) {
      const result = await renderCompressedPdf(
        file,
        qualities[attempt],
        rotation,
        (page, pageCount) => onProgress(attempt, qualities.length, page, pageCount),
      );
      bestResult = result.bytes;
      if (!result.hasAdjustableImages || result.bytes.byteLength <= targetBytes) break;
    }
    return keepSmallerResult(file, bestResult, rotation);
  }

  const result = await renderCompressedPdf(file, percentage / 100, rotation, (page, pageCount) => onProgress(0, 1, page, pageCount));
  return keepSmallerResult(file, result.bytes, rotation);
}

export function isPdf(file) {
  return file.type === 'application/pdf' || file.name.toLowerCase().endsWith('.pdf');
}
