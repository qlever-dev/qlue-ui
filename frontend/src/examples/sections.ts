// ┌──────────────────────────────────────┐ \\
// │ Copyright © 2024-2026 Ioannis Nezis  │ \\
// ├──────────────────────────────────────┤ \\
// │ Licensed under the MIT license.      │ \\
// └──────────────────────────────────────┘ \\

// The example list is a flat `<ul>`: each section is a header row followed by
// the rows of its examples. A flat list keeps drag-reordering simple, because
// moving a row below another header is all it takes to change its section.

const SECTION_CLASS = 'example-section';
/** Header of the examples without a section, when other examples have one. */
const NO_SECTION_LABEL = 'Other';

/** Builds the header row of a section, `null` being the examples without one. */
export function createSectionHeader(section: string | null): HTMLLIElement {
  const li = document.createElement('li');
  li.className = `${SECTION_CLASS} select-none px-2.5 pt-3 pb-1 text-xs font-semibold uppercase tracking-wide text-neutral-500 dark:text-neutral-400`;
  li.dataset.section = section ?? '';
  li.innerText = section ?? NO_SECTION_LABEL;
  return li;
}

export function isSectionHeader(element: Element | null): boolean {
  return element?.classList.contains(SECTION_CLASS) ?? false;
}

/** The rows of the examples, without the section headers. */
export function exampleRows(list: HTMLUListElement): HTMLLIElement[] {
  return Array.from(list.querySelectorAll<HTMLLIElement>(`li:not(.${SECTION_CLASS})`));
}

export function hasSections(list: HTMLUListElement): boolean {
  return list.querySelector(`li.${SECTION_CLASS}`) !== null;
}

/** The section of an example row, taken from the closest header above it. */
export function sectionOf(row: HTMLLIElement): string | null {
  for (let e = row.previousElementSibling; e !== null; e = e.previousElementSibling) {
    if (isSectionHeader(e)) return (e as HTMLLIElement).dataset.section || null;
  }
  return null;
}

/** Hides every section header that has no visible example below it. */
export function updateSectionHeaders(list: HTMLUListElement) {
  let header: HTMLLIElement | null = null;
  for (const li of Array.from(list.children) as HTMLLIElement[]) {
    if (isSectionHeader(li)) {
      header = li;
      header.classList.add('hidden');
    } else if (header !== null && !li.classList.contains('hidden')) {
      header.classList.remove('hidden');
      header = null;
    }
  }
}
