// 中英/数字混排自动补空格；允许跨过 ** 粗体标记边界（标记两侧不留在可见文本中）
export function spaceCjkLatin(text: string): string {
  return text
    .replace(/([\u3400-\u9fff])(\*{0,2})([A-Za-z0-9])/g, '$1 $2$3')
    .replace(/([A-Za-z0-9])(\*{0,2})([\u3400-\u9fff])/g, '$1$2 $3');
}
