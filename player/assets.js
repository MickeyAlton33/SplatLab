// The same camera and photo renderer runs from a local server or one packed file.
const embedded = document.getElementById('capture-data');
const data = embedded ? JSON.parse(embedded.textContent) : null;
export const model = () => (data ? data.model : fetch('/model.json').then((r) => r.json()));
export const sources = () => (data ? data.sources : fetch('/sources.json').then((r) => r.json()));
export const gaussian = () =>
  data
    ? { fileBytes: window.localBytes('/room.spz'), fileType: 'spz', fileName: 'room.spz' }
    : { url: '/room.ply' };
export const picture = (key) => (data ? window.localResource(key) : key);
export const depth = (key) =>
  data ? window.localBytes(key, true).buffer : fetch(key).then((r) => r.arrayBuffer());
