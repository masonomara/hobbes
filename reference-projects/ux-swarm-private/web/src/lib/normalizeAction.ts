export function normalizeAction(raw: string): string {
  if (raw.startsWith('→ navigated to:')) {
    return `Navigated to ${raw.replace('→ navigated to:', '').trim()}`
  }

  const colonIdx = raw.indexOf(':')
  if (colonIdx === -1) {
    if (raw === 'done') return 'Completed task'
    if (raw === 'give_up') return 'Gave up'
    if (raw.toLowerCase() === 'scroll') return 'Scrolled'
    return raw
  }

  const verb = raw.slice(0, colonIdx).trim()
  const rest = raw.slice(colonIdx + 1).trim()
  const arrowIdx = rest.indexOf(' → ')
  const elemRaw = arrowIdx >= 0 ? rest.slice(0, arrowIdx).trim() : rest
  const textValue = arrowIdx >= 0 ? rest.slice(arrowIdx + 3).trim() : null
  const elem = elemRaw.replace(/^(BUTTON|INPUT|SELECT|TEXTAREA|A|LINK|IMG|SPAN|DIV|LABEL)\s+/i, '').trim() || elemRaw

  switch (verb) {
    case 'click':
      return `Clicked ${elem}`
    case 'type':
      return textValue ? `Typed ${textValue}` : `Typed into ${elem}`
    case 'scroll': {
      const px = parseInt(rest)
      if (!isNaN(px)) return px > 0 ? 'Scrolled down' : 'Scrolled up'
      return 'Scrolled'
    }
    case 'hover':
      return `Hovered over ${elem}`
    case 'press_key':
      return `Pressed ${rest}`
    case 'select_option':
      return textValue ? `Selected ${textValue}` : `Selected from ${elem}`
    default:
      return raw
  }
}
