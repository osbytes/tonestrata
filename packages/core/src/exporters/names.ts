/** A title as a safe file name. */
export function fileName(text: string): string {
  const name = text
    .normalize('NFKD')
    .replace(/[̀-ͯ]/g, '')
    .replace(/[^\w\- ]+/g, ' ')
    .trim()
    .replace(/\s+/g, '-')
    .toLowerCase();
  return name.slice(0, 60) || 'scene';
}
