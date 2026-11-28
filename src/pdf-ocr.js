const asset = path => new URL('../vendor/ocr/' + path, import.meta.url).href;

export async function createPdfOcr() {
  const {default: Tesseract} = await import('../vendor/ocr/tesseract.esm.min.js');
  const worker = await Tesseract.createWorker(['hrv', 'eng'], 1, {
    workerPath: asset('worker.min.js'),
    corePath: asset('core'),
    langPath: asset('lang'),
    cacheMethod: 'none',
    workerBlobURL: false,
  });
  return {
    async recognize(page) {
      const original = page.getViewport({scale: 1});
      const scale = Math.min(3, 2200 / Math.max(original.width, original.height));
      const viewport = page.getViewport({scale});
      const canvas = document.createElement('canvas');
      canvas.width = Math.max(1, Math.ceil(viewport.width));
      canvas.height = Math.max(1, Math.ceil(viewport.height));
      try {
        await page.render({canvasContext: canvas.getContext('2d'), viewport}).promise;
        const {data} = await worker.recognize(canvas, {}, {text: true, tsv: true});
        const words = (data.tsv ?? '').split(/\r?\n/).slice(1)
          .map(row => row.split('\t')).filter(row => row[0] === '5' && row[11]?.trim());
        const baselines = new Map();
        const items = words.map(row => {
          const line = row.slice(1, 5).join(':');
          const y = baselines.get(line) ?? -Number(row[7]) / scale;
          baselines.set(line, y);
          return {str: row[11], transform: [1, 0, 0, 1, Number(row[6]) / scale, y]};
        });
        return {text: data.text.trim(), items: words.every(row => Number(row[10]) >= 65) ? items : []};
      } finally {
        canvas.width = 0;
        canvas.height = 0;
      }
    },
    close: () => worker.terminate(),
  };
}
