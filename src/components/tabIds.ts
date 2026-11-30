/** Ids de una pestaña (`Tabs`) y de su panel, para `aria-controls` / `aria-labelledby`. */
export function tabIds(base: string, tab: string): { tab: string; panel: string } {
  return { tab: `${base}-tab-${tab}`, panel: `${base}-panel-${tab}` };
}
