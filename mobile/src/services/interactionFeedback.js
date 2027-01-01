function collectText(node, parts) {
  if (node === null || node === undefined || typeof node === 'boolean') return;
  if (Array.isArray(node)) {
    node.forEach((child) => collectText(child, parts));
    return;
  }
  if (typeof node === 'string' || typeof node === 'number') {
    parts.push(String(node));
    return;
  }
  if (typeof node !== 'object' || !node.props) return;

  collectText(node.props.children, parts);
}

function firstVisibleText(node) {
  if (node === null || node === undefined || typeof node === 'boolean') return '';
  if (Array.isArray(node)) {
    for (const child of node) {
      const text = firstVisibleText(child);
      if (text) return text;
    }
    return '';
  }
  if (typeof node === 'string' || typeof node === 'number') return String(node).trim();
  if (typeof node !== 'object' || !node.props) return '';

  const typeName = typeof node.type === 'string'
    ? node.type
    : node.type?.displayName || node.type?.name || '';
  if (String(typeName).toLowerCase().includes('text')) {
    const parts = [];
    collectText(node.props.children, parts);
    return parts.join(' ').replace(/\s+/g, ' ').trim();
  }
  return firstVisibleText(node.props.children);
}

export function getInteractionSpeechLabel(accessibilityLabel, children, fallback) {
  const explicitLabel = String(accessibilityLabel || '').trim();
  if (explicitLabel) return explicitLabel;

  return firstVisibleText(children) || fallback;
}
