export function readSetting(name, fallback) {
  try {
    return localStorage.getItem(`intellinote:${name}`) ?? fallback;
  } catch {
    return fallback;
  }
}

export function saveSetting(name, value) {
  try {
    localStorage.setItem(`intellinote:${name}`, value);
  } catch {}
}
