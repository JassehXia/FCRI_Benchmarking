/**
 * Prints one page of the app as a report: only `root` is printed, without the app around it (title bar, tabs,
 * side panels, status bar), under a Honda heading (the wordmark over a red line). The print styles live in
 * index.css under `@media print` (see `.print-root`): the page's own heading and anything marked
 * `data-print-hide` are left out, and each direct child of a `.print-sections` container is a section kept
 * whole on a page where it fits.
 */
export function printReport(root: HTMLElement | null, { brand: withBrand = true, title }: {
  /** false when `root` draws its own Honda heading (the Benchmark Report) */
  brand?: boolean
  /** The browser offers the page title as the PDF's file name */
  title?: string
} = {}) {
  if (!root) return window.print()
  root.classList.add('print-root')
  document.documentElement.classList.add('is-printing-report')
  const brand = withBrand ? brandHeading() : null
  if (brand) root.prepend(brand)
  const pageTitle = document.title
  if (title) document.title = title
  const done = () => {
    brand?.remove()
    document.title = pageTitle
    root.classList.remove('print-root')
    document.documentElement.classList.remove('is-printing-report')
    window.removeEventListener('afterprint', done)
  }
  window.addEventListener('afterprint', done)
  window.print()
}

/** The wordmark the title bar is showing: the logo file when there is one, otherwise the typed HONDA. */
function brandHeading() {
  const heading = document.createElement('div')
  heading.className = 'print-brand'
  const logo = document.querySelector<HTMLImageElement>('.theme-titlebar .honda-logo-img')
  if (logo && !logo.hidden && logo.complete && logo.naturalWidth) {
    heading.append(logo.cloneNode() as HTMLImageElement)
  } else {
    const word = document.createElement('span')
    word.className = 'honda-wordmark'
    word.textContent = 'HONDA'
    heading.append(word)
  }
  return heading
}
