import { documentDisplayTitle } from "../presentation/documentDisplayTitle";
import { useEffect, useState, useRef } from 'react';
import { coreCommand } from '../api/core';
import type { SearchDto } from '../api/generated/core-contract';
import { stateLabel } from '../presentation/labels';
import './GlobalSearch.css';

interface SearchResult {
  id: string;
  type: 'document' | 'knowledge' | 'conversation' | 'learning';
  title: string;
  content?: string;
  breadcrumb?: string[];
  icon?: string;
}

const sha256Pattern = /^[a-f0-9]{64}$/;

function toResults(data: SearchDto): SearchResult[] {
  if (!Array.isArray(data.documents) || !Array.isArray(data.items) || !Array.isArray(data.transforms)
    || data.document_count !== data.documents.length || data.count !== data.items.length
    || data.transform_count !== data.transforms.length) {
    throw new Error('搜索结果身份或数量不兼容。');
  }
  const rows: SearchResult[] = [
    ...data.documents.map(row => {
      if (typeof row.document_id !== 'string' || !row.document_id || typeof row.title !== 'string'
        || !Number.isSafeInteger(row.version) || row.version < 1 || !sha256Pattern.test(row.content_sha256)) {
        throw new Error('文档搜索结果身份不兼容。');
      }
      return {
        id: `document:${row.document_id}`,
        type: 'document' as const,
        title: row.title,
        content: row.head,
        breadcrumb: ['知识库', `v${row.version}`],
        icon: '📄',
      };
    }),
    ...data.items.map(row => {
      if (typeof row.knowledge_id !== 'string' || !row.knowledge_id || typeof row.head !== 'string'
        || typeof row.status !== 'string' || typeof row.active !== 'boolean') {
        throw new Error('知识搜索结果身份不兼容。');
      }
      return {
        id: `knowledge:${row.knowledge_id}`,
        type: 'knowledge' as const,
        title: row.head,
        content: `${stateLabel(row.status)} · ${row.active ? '有效' : '非有效'}`,
        breadcrumb: ['知识'],
        icon: '💡',
      };
    }),
    ...data.transforms.map(row => {
      if (!Number.isSafeInteger(row.transform_id) || row.transform_id < 1
        || typeof row.source_id !== 'string' || !row.source_id || typeof row.head !== 'string') {
        throw new Error('提取文本搜索结果身份不兼容。');
      }
      return {
        id: `transform:${row.transform_id}`,
        type: 'document' as const,
        title: row.head,
        content: '来源原件 · 提取文本',
        breadcrumb: ['提取文本'],
        icon: '📄',
      };
    }),
  ];
  if (new Set(rows.map(row => row.id)).size !== rows.length) {
    throw new Error('搜索结果包含重复身份。');
  }
  return rows;
}

interface GlobalSearchProps {
  isOpen: boolean;
  onClose: () => void;
  onSelect: (result: SearchResult) => void;
}

export function GlobalSearch({ isOpen, onClose, onSelect }: GlobalSearchProps) {
  const [query, setQuery] = useState('');
  const [results, setResults] = useState<SearchResult[]>([]);
  const [selectedIndex, setSelectedIndex] = useState(0);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const inputRef = useRef<HTMLInputElement>(null);
  const epoch = useRef(0);

  useEffect(() => {
    epoch.current++;
    if (isOpen) {
      inputRef.current?.focus();
      setQuery('');
      setResults([]);
      setSelectedIndex(0);
      setBusy(false);
      setError('');
    }
  }, [isOpen]);
  useEffect(() => () => { epoch.current++; }, []);

  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (!isOpen) return;

      switch (e.key) {
        case 'Escape':
          onClose();
          break;
        case 'ArrowDown':
          e.preventDefault();
          setSelectedIndex(prev => Math.min(prev + 1, results.length - 1));
          break;
        case 'ArrowUp':
          e.preventDefault();
          setSelectedIndex(prev => Math.max(prev - 1, 0));
          break;
        case 'Enter':
          e.preventDefault();
          if (results[selectedIndex]) {
            onSelect(results[selectedIndex]);
            onClose();
          }
          break;
      }
    };

    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [isOpen, results, selectedIndex, onClose, onSelect]);

  const handleSearch = (value: string) => {
    const request = ++epoch.current;
    setQuery(value);
    setSelectedIndex(0);
    setResults([]);
    setError('');
    const text = value.trim();
    if (!text) {
      setBusy(false);
      return;
    }
    if (new TextEncoder().encode(text).length > 512) {
      setBusy(false);
      setError('搜索文字超过本地检索长度限制，请缩短后重试。');
      return;
    }
    setBusy(true);
    void coreCommand<SearchDto>('search', { q: text, active_only: false })
      .then(data => {
        if (request !== epoch.current) return;
        setResults(toResults(data));
      })
      .catch(() => {
        if (request !== epoch.current) return;
        setError('本地内容搜索失败，请重试。');
      })
      .finally(() => {
        if (request === epoch.current) setBusy(false);
      });
  };

  if (!isOpen) return null;

  const groupedResults = results.reduce((acc, result) => {
    if (!acc[result.type]) acc[result.type] = [];
    acc[result.type].push(result);
    return acc;
  }, {} as Record<string, SearchResult[]>);

  const typeLabels = {
    document: '文档',
    knowledge: '知识',
    conversation: 'AI对话',
    learning: '学习'
  };

  return (
    <div className="global-search-overlay" onClick={onClose}>
      <div className="global-search-modal" onClick={e => e.stopPropagation()}>
        <div className="global-search-input-wrapper">
          <span className="global-search-icon">🔍</span>
          <input
            ref={inputRef}
            type="text"
            value={query}
            onChange={e => handleSearch(e.target.value)}
            placeholder="搜索文档、知识、学习内容..."
            className="global-search-input"
          />
          <span className="global-search-shortcut">Esc</span>
        </div>

        <div className="global-search-results">
          {busy ? <p role="status">正在读取本地对象…</p> : null}
          {error ? <p role="alert">{error}</p> : null}
          {!busy && !error && results.length === 0 ? (
            <div className="search-empty">
              <div className="search-empty-icon">🔍</div>
              <p>
                {query ? '没有找到匹配的内容' : '输入关键词开始搜索'}
              </p>
            </div>
          ) : (
            Object.entries(groupedResults).map(([type, items]) => (
              <div key={type} className="search-results-group">
                <div className="search-results-group-title">
                  {typeLabels[type as keyof typeof typeLabels]}
                </div>
                {items.map((result) => {
                  const globalIndex = results.indexOf(result);
                  return (
                    <div
                      key={result.id}
                      className={`search-result-item ${
                        globalIndex === selectedIndex ? 'selected' : ''
                      }`}
                      onClick={() => {
                        onSelect(result);
                        onClose();
                      }}
                    >
                      <div className="search-result-icon">
                        {result.icon || '📄'}
                      </div>
                      <div className="search-result-content">
                        <div className="search-result-title">
                          {documentDisplayTitle(result.title)}
                        </div>
                        {result.content && (
                          <div className="search-result-meta">
                            {result.content}
                          </div>
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>
            ))
          )}
        </div>

        <div className="search-footer">
          <div className="search-footer-shortcuts">
            <span className="search-footer-shortcut">
              <span className="search-footer-key">↑↓</span> 导航
            </span>
            <span className="search-footer-shortcut">
              <span className="search-footer-key">Enter</span> 打开
            </span>
            <span className="search-footer-shortcut">
              <span className="search-footer-key">Esc</span> 关闭
            </span>
          </div>
        </div>
      </div>
    </div>
  );
}
