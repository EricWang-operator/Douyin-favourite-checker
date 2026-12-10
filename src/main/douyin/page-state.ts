export type PageState = { ready: boolean; captcha: boolean }

export function inspectPageState(): PageState {
  const visible = (element: Element) => {
    const rect = element.getBoundingClientRect()
    return (
      rect.width >= 30 &&
      rect.height >= 15 &&
      rect.bottom > 0 &&
      rect.right > 0 &&
      rect.top < innerHeight &&
      rect.left < innerWidth &&
      !element.closest('[hidden], [inert], [aria-hidden="true"]') &&
      (typeof element.checkVisibility !== 'function' ||
        element.checkVisibility({
          checkOpacity: true,
          checkVisibilityCSS: true
        }))
    )
  }

  const ready = !!document.body && ['interactive', 'complete'].includes(document.readyState)
  const challengeUrl = /(?:^|[/_-])(?:captcha|verify|verification)(?:$|[/_-])/i.test(location.pathname)
  const challengeText =
    /拖动滑块|滑动.{0,12}(?:验证|拼图)|完成安全验证|请完成验证|安全验证|旋转.{0,12}(?:图片|验证)|slider captcha|security verification/i

  const challengeWidget = (element: Element) => {
    if (!visible(element) || element.matches('input, button, label, select, textarea')) return false
    return (
      element.matches('iframe[src*="/captcha"], iframe[src*="/verify"]') ||
      /secsdk[-_]captcha|captcha[-_]verify|verify[-_]captcha/i.test(`${element.id} ${element.className}`) ||
      challengeText.test(element.textContent ?? '') ||
      !!element.querySelector('[class*="captcha-slider"], [class*="captcha_slider"], [role="slider"]')
    )
  }

  const widgets = document.querySelectorAll(
    '[id*="captcha" i], [class*="captcha" i], iframe[src*="/captcha"], iframe[src*="/verify"], [data-testid*="captcha"]'
  )
  const dialogs = document.querySelectorAll('[role="dialog"], [id*="verify"], [class*="verify"]')

  return {
    ready,
    captcha:
      ready &&
      (challengeUrl ||
        [...widgets].some(challengeWidget) ||
        [...dialogs].some((el) => visible(el) && challengeText.test(el.textContent ?? '')))
  }
}

export const pageStateScript = `(${inspectPageState.toString()})()`
