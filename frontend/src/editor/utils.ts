// NOTE: Shared utilities for converting between LSP and Monaco editor types.

import * as monaco from 'monaco-editor';
import type { Range } from '../types/lsp_messages';

// NOTE: Convert LSP 0-based range to Monaco 1-based range.
export function toMonacoRange(range: Range): monaco.Range {
  return new monaco.Range(
    range.start.line + 1,
    range.start.character + 1,
    range.end.line + 1,
    range.end.character + 1
  );
}

// NOTE: Fold the frontmatter comment (the leading block of `#+` lines) of the
// document shown in the editor, so that the query itself is at the top. Only
// the first line of the comment stays visible. Does nothing for a document
// that does not start with such a comment.
export function foldFrontmatter(editor: monaco.editor.ICodeEditor): void {
  const lines = editor.getModel()?.getLinesContent() ?? [];
  const first = lines.findIndex((line) => line.trim() !== '');
  if (first === -1 || !lines[first].trimStart().startsWith('#+')) return;
  // NOTE: The fold action waits for the folding ranges of the language server.
  editor.trigger('foldFrontmatter', 'editor.fold', { selectionLines: [first] });
}
