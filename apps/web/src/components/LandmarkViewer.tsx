import React, { useState, useEffect, useCallback, useMemo, useRef } from 'react';
import Markdown from 'react-markdown';
import type {
  ApiError,
  LandmarkContent,
  LandmarkSelection,
  ReadingGuidanceItem,
} from '@archlens/shared';
import {
  X,
  FileText,
  AlertTriangle,
  Copy,
  Check,
  GitCommit,
  ChevronLeft,
  ChevronRight,
  Maximize2,
  AlertCircle,
} from 'lucide-react';
import { Badge } from './ui/Badge.tsx';
import { tokenizeCodeLines, type TokenType } from '../utils/codeTokenizer.ts';
import type { ReadingNavigationState } from '../utils/landmarkCache.ts';

interface LandmarkViewerProps {
  content: LandmarkContent | null;
  selection?: LandmarkSelection | null;
  loading: boolean;
  error?: ApiError | null;
  pinnedRef?: string | null;
  readingNav?: ReadingNavigationState | null;
  onNavigateStep?: (_item: ReadingGuidanceItem) => void;
  onLoadFullFile?: () => void;
  onClose: () => void;
}

const TOKEN_CLASSES: Record<TokenType, string> = {
  plain: 'text-slate-200',
  comment: 'text-slate-500 italic',
  string: 'text-emerald-300',
  number: 'text-amber-300',
  keyword: 'text-purple-300 font-medium',
  type: 'text-cyan-300',
  punctuation: 'text-slate-400',
};

export const LandmarkViewer: React.FC<LandmarkViewerProps> = ({
  content,
  selection,
  loading,
  error,
  pinnedRef,
  readingNav,
  onNavigateStep,
  onLoadFullFile,
  onClose,
}) => {
  const [copied, setCopied] = useState(false);
  const firstHighlightedRef = useRef<HTMLTableRowElement | null>(null);

  const handleKeyDown = useCallback(
    (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        onClose();
      }
    },
    [onClose]
  );

  useEffect(() => {
    if (content || loading || error) {
      window.addEventListener('keydown', handleKeyDown);
      document.body.style.overflow = 'hidden';
    }
    return () => {
      window.removeEventListener('keydown', handleKeyDown);
      document.body.style.overflow = 'unset';
    };
  }, [content, loading, error, handleKeyDown]);

  const highlightStart = selection?.highlightStartLine;
  const highlightEnd = selection?.highlightEndLine ?? highlightStart;

  useEffect(() => {
    if (content && highlightStart && firstHighlightedRef.current) {
      firstHighlightedRef.current.scrollIntoView({ block: 'center' });
    }
  }, [content, highlightStart]);

  const tokenizedLines = useMemo(() => {
    if (!content || content.isTruncated || !content.content) {
      return [];
    }
    return tokenizeCodeLines(content.content, content.language, content.path);
  }, [content]);

  if (!content && !loading && !error) return null;

  const handleCopy = async () => {
    if (!content?.content) return;
    try {
      await navigator.clipboard.writeText(content.content);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch {
      // Clipboard fallback
    }
  };

  const activeName = content?.name || selection?.name || '';
  const activePath = content?.path || selection?.path || 'Loading file content...';
  const displayRef = content?.ref || pinnedRef || null;

  const isMarkdown =
    (activeName.toLowerCase().endsWith('.md') || activeName.toLowerCase().endsWith('.markdown')) &&
    !highlightStart;

  const startLine = content?.startLine ?? 1;
  const endLine = content?.endLine ?? (content ? startLine + Math.max(0, tokenizedLines.length - 1) : 0);
  const totalLines = content?.totalLines;

  const hasContextBanner = Boolean(
    selection?.step ||
      selection?.rationale ||
      selection?.description ||
      selection?.highlightStartLine ||
      (readingNav && readingNav.total > 1)
  );

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="landmark-viewer-title"
      onClick={onClose}
      className="fixed inset-0 z-50 bg-black/80 backdrop-blur-sm flex items-center justify-center p-4 sm:p-6"
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="bg-slate-900 border border-slate-700/80 rounded-2xl w-full max-w-5xl max-h-[90vh] flex flex-col shadow-2xl overflow-hidden animate-in fade-in zoom-in-95 duration-150"
      >
        {/* Modal Header */}
        <div className="px-6 py-3.5 border-b border-slate-800 flex items-center justify-between gap-3 bg-slate-950/70">
          <div className="flex items-center gap-3 min-w-0 pr-2">
            <div className="p-1.5 rounded-lg bg-blue-500/10 text-blue-400 border border-blue-500/20 shrink-0">
              <FileText size={16} />
            </div>
            <div className="min-w-0">
              <h3
                id="landmark-viewer-title"
                className="font-mono text-xs sm:text-sm font-semibold text-white truncate"
                title={activePath}
              >
                {activePath}
              </h3>
              <div className="flex flex-wrap items-center gap-2 mt-0.5">
                {content && (
                  <>
                    <span className="text-[11px] text-slate-400 font-mono">
                      {(content.size / 1024).toFixed(1)} KB
                    </span>
                    <span className="text-slate-600">•</span>
                    <Badge variant="neutral" size="xs" mono>
                      {content.encoding || 'utf-8'}
                    </Badge>
                    {content.language && (
                      <Badge variant="cyan" size="xs" mono>
                        {content.language}
                      </Badge>
                    )}
                  </>
                )}
                {displayRef && (
                  <span
                    className="inline-flex items-center gap-1 text-[11px] font-mono text-slate-300 bg-slate-800/80 px-1.5 py-0.5 rounded border border-slate-700/80"
                    title={`Pinned snapshot ref: ${displayRef}`}
                  >
                    <GitCommit size={11} className="text-blue-400" />
                    {displayRef.slice(0, 7)}
                  </span>
                )}
              </div>
            </div>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            {content?.content && !error && (
              <button
                type="button"
                onClick={handleCopy}
                className="inline-flex items-center gap-1.5 text-xs px-2.5 py-1.5 bg-slate-800 hover:bg-slate-700 text-slate-300 hover:text-white rounded-lg border border-slate-700/80 transition cursor-pointer focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-blue-500"
                title="Copy displayed content"
              >
                {copied ? (
                  <>
                    <Check size={13} className="text-emerald-400" />
                    <span className="text-emerald-400 font-medium">Copied</span>
                  </>
                ) : (
                  <>
                    <Copy size={13} />
                    <span>Copy</span>
                  </>
                )}
              </button>
            )}

            <button
              type="button"
              onClick={onClose}
              className="p-1.5 text-slate-400 hover:text-white hover:bg-slate-800 rounded-lg transition cursor-pointer focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-blue-500"
              aria-label="Close landmark viewer (Esc)"
            >
              <X size={18} />
            </button>
          </div>
        </div>

        {/* Context & Start Here Navigation Banner */}
        {hasContextBanner && (
          <div className="px-6 py-2.5 border-b border-slate-800/80 bg-slate-900/90 flex flex-col sm:flex-row sm:items-center justify-between gap-2.5">
            <div className="min-w-0 space-y-1">
              <div className="flex flex-wrap items-center gap-2">
                {selection?.step && (
                  <Badge variant="primary" size="xs">
                    Start Here Step {selection.step}
                    {readingNav ? ` of ${readingNav.total}` : ''}
                  </Badge>
                )}
                {selection?.role && (
                  <Badge variant="purple" size="xs" mono>
                    {selection.role}
                  </Badge>
                )}
                {highlightStart && (
                  <Badge variant="cyan" size="xs" mono>
                    Target lines {highlightStart}–{highlightEnd}
                  </Badge>
                )}
              </div>
              {(selection?.rationale || selection?.description) && (
                <p className="text-xs text-slate-300 leading-snug">
                  {selection.rationale || selection.description}
                </p>
              )}
              {selection?.evidence && (
                <div className="flex items-center gap-1.5 text-[11px] text-slate-400">
                  <span className="text-[10px] uppercase tracking-wider font-semibold text-slate-500 bg-slate-950 px-1.5 py-0.5 rounded border border-slate-800 shrink-0">
                    {selection.evidenceSource || 'evidence'}
                  </span>
                  <span className="font-mono text-slate-400 truncate" title={selection.evidence}>
                    {selection.evidence}
                  </span>
                </div>
              )}
            </div>

            {readingNav && readingNav.total > 1 && onNavigateStep && (
              <div className="flex items-center gap-1.5 shrink-0">
                <button
                  type="button"
                  disabled={!readingNav.prevItem || loading}
                  onClick={() => readingNav.prevItem && onNavigateStep(readingNav.prevItem)}
                  className="inline-flex items-center gap-1 text-xs px-2.5 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 disabled:opacity-40 disabled:cursor-not-allowed text-slate-200 border border-slate-700/80 transition cursor-pointer"
                  title={
                    readingNav.prevItem
                      ? `Step ${readingNav.prevItem.step}: ${readingNav.prevItem.path}`
                      : 'First step'
                  }
                >
                  <ChevronLeft size={14} />
                  <span>Previous</span>
                </button>
                <button
                  type="button"
                  disabled={!readingNav.nextItem || loading}
                  onClick={() => readingNav.nextItem && onNavigateStep(readingNav.nextItem)}
                  className="inline-flex items-center gap-1 text-xs px-2.5 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 disabled:opacity-40 disabled:cursor-not-allowed text-slate-200 border border-slate-700/80 transition cursor-pointer"
                  title={
                    readingNav.nextItem
                      ? `Step ${readingNav.nextItem.step}: ${readingNav.nextItem.path}`
                      : 'Last step'
                  }
                >
                  <span>Next</span>
                  <ChevronRight size={14} />
                </button>
              </div>
            )}
          </div>
        )}

        {/* Modal Content Body */}
        <div className="p-6 overflow-y-auto flex-1 bg-slate-950/40 text-sm">
          {loading ? (
            <div className="py-20 text-center text-slate-400 flex flex-col items-center gap-3">
              <div className="w-8 h-8 border-2 border-blue-500 border-t-transparent rounded-full animate-spin" />
              <span className="text-xs">
                {displayRef
                  ? `Fetching ${displayRef.slice(0, 7)} snapshot content from GitHub API...`
                  : 'Fetching landmark content from GitHub API...'}
              </span>
            </div>
          ) : error ? (
            <div className="p-5 rounded-xl bg-red-950/30 border border-red-900/60 flex items-start gap-3">
              <AlertCircle size={18} className="text-red-400 shrink-0 mt-0.5" />
              <div className="space-y-1.5">
                <div className="text-xs font-semibold text-red-200">
                  {error.error}: Unable to preview file
                </div>
                <p className="text-xs text-red-300/90 leading-relaxed">{error.message}</p>
                {error.suggestedAction && (
                  <p className="text-[11px] text-slate-400">{error.suggestedAction}</p>
                )}
              </div>
            </div>
          ) : content ? (
            <div className="space-y-3">
              {content.isTruncated && (
                <div className="p-3 bg-amber-950/40 border border-amber-800/60 rounded-xl flex items-center gap-2.5 text-xs text-amber-300">
                  <AlertTriangle size={16} className="shrink-0 text-amber-400" />
                  <span>
                    This file exceeded the 256 KB landmark preview bound and cannot be loaded in full.
                  </span>
                </div>
              )}

              {!content.isTruncated && totalLines !== undefined && (
                <div className="px-3.5 py-2 rounded-lg bg-slate-900/80 border border-slate-800 flex flex-wrap items-center justify-between gap-2 text-xs">
                  <span className="font-mono text-slate-400">
                    {totalLines === 0
                      ? 'Empty file (0 lines)'
                      : `Showing lines ${startLine}–${endLine} of ${totalLines}`}
                    {content.excerptTruncated ? ' (bounded peek)' : ''}
                  </span>
                  {content.excerptTruncated && onLoadFullFile && (
                    <button
                      type="button"
                      onClick={onLoadFullFile}
                      className="inline-flex items-center gap-1.5 text-xs font-medium px-2.5 py-1 rounded-md bg-blue-600/20 hover:bg-blue-600/30 text-blue-300 border border-blue-500/30 transition cursor-pointer"
                    >
                      <Maximize2 size={12} />
                      <span>Load Full File</span>
                    </button>
                  )}
                </div>
              )}

              {content.isTruncated ? (
                <div className="rounded-xl border border-slate-800 bg-slate-950 p-4 font-mono text-xs text-slate-400">
                  {content.content}
                </div>
              ) : isMarkdown ? (
                <article className="prose prose-invert max-w-none text-slate-300 space-y-4 leading-relaxed [&>h1]:text-2xl [&>h1]:font-bold [&>h1]:text-white [&>h1]:pb-2 [&>h1]:border-b [&>h1]:border-slate-800 [&>h2]:text-xl [&>h2]:font-semibold [&>h2]:text-white [&>h3]:text-base [&>h3]:font-semibold [&>h3]:text-slate-200 [&>p]:text-slate-300 [&>p]:text-xs sm:[&>p]:text-sm [&>ul]:list-disc [&>ul]:pl-5 [&>ol]:list-decimal [&>ol]:pl-5 [&>pre]:bg-slate-950 [&>pre]:p-4 [&>pre]:rounded-xl [&>pre]:border [&>pre]:border-slate-800 [&>pre]:overflow-x-auto [&>code]:bg-slate-800 [&>code]:px-1.5 [&>code]:py-0.5 [&>code]:rounded [&>code]:text-blue-300 [&>a]:text-blue-400 hover:[&>a]:underline [&>table]:w-full [&>table]:border-collapse [&>table]:text-xs [&>table_th]:border [&>table_th]:border-slate-800 [&>table_th]:p-2 [&>table_th]:bg-slate-900 [&>table_td]:border [&>table_td]:border-slate-800 [&>table_td]:p-2">
                  <Markdown>{content.content}</Markdown>
                </article>
              ) : (
                <div className="rounded-xl border border-slate-800 overflow-x-auto bg-slate-950 font-mono text-xs">
                  <table className="w-full border-collapse">
                    <tbody>
                      {tokenizedLines.map((lineTokens, idx) => {
                        const lineNumber = startLine + idx;
                        const isHighlighted =
                          highlightStart !== undefined &&
                          highlightEnd !== undefined &&
                          lineNumber >= highlightStart &&
                          lineNumber <= highlightEnd;
                        const isFirstHighlight =
                          highlightStart !== undefined && lineNumber === highlightStart;

                        return (
                          <tr
                            key={lineNumber}
                            ref={isFirstHighlight ? firstHighlightedRef : undefined}
                            className={
                              isHighlighted
                                ? 'bg-blue-500/15 border-l-2 border-blue-400'
                                : 'hover:bg-slate-900/50'
                            }
                          >
                            <td className="select-none text-right pr-3 pl-3 py-0.5 text-slate-600 border-r border-slate-800/80 w-12 align-top">
                              {lineNumber}
                            </td>
                            <td className="pl-4 pr-4 py-0.5 whitespace-pre text-slate-200 leading-relaxed">
                              {lineTokens.length === 0
                                ? ' '
                                : lineTokens.map((tok, tIdx) => (
                                    <span key={tIdx} className={TOKEN_CLASSES[tok.type]}>
                                      {tok.value}
                                    </span>
                                  ))}
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              )}
            </div>
          ) : null}
        </div>
      </div>
    </div>
  );
};
