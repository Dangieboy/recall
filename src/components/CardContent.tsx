import { useEffect, useMemo, useState } from 'react';
import { hasMediaRefs, renderContent } from '../lib/content';
import type { ContentFormat } from '../lib/database.types';
import { resolveMediaInHtml, stripMediaSources } from '../lib/media';
import { useAuth } from '../features/auth/AuthContext';

interface CardContentProps {
  content: string;
  format: ContentFormat;
  className?: string;
}

/** Sanitized card content; `media:` references are swapped for signed URLs. */
export function CardContent({ content, format, className = '' }: CardContentProps) {
  const { user } = useAuth();
  const safe = useMemo(() => renderContent(content, format), [content, format]);
  const needsMedia = hasMediaRefs(safe);
  const [resolved, setResolved] = useState<{ source: string; html: string } | null>(null);

  useEffect(() => {
    if (!needsMedia || !user) return;
    let active = true;
    resolveMediaInHtml(safe, user.id).then((html) => {
      if (active) setResolved({ source: safe, html });
    });
    return () => {
      active = false;
    };
  }, [safe, needsMedia, user]);

  const html = !needsMedia ? safe : resolved?.source === safe ? resolved.html : stripMediaSources(safe);
  return <div className={`card-content ${className}`} dangerouslySetInnerHTML={{ __html: html }} />;
}
