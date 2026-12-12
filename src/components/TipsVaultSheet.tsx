import { useMemo, useState } from 'react';
import { Bookmark, Heart, Search, Share2 } from 'lucide-react';
import type { TipCategory } from '../db';
import { TIPS_LIBRARY, type Tip } from '../lib/tipEngine';
import { Sheet } from './ui/Sheet';

interface Props {
  open: boolean;
  onClose: () => void;
  favoriteIds: string[];
  savedIds: string[];
  onToggleFavorite: (id: string) => void;
  onToggleSaved: (id: string) => void;
}

type FilterMode = 'saved' | 'favorites' | 'all';

const CATEGORY_LABELS: Record<TipCategory, string> = {
  craving: 'Craving',
  mindset: 'Mindset',
  health: 'Health',
  motivation: 'Motivation',
  lifestyle: 'Lifestyle',
  relapse: 'Slip recovery'
};

export function TipsVaultSheet({
  open,
  onClose,
  favoriteIds,
  savedIds,
  onToggleFavorite,
  onToggleSaved
}: Props) {
  const [filter, setFilter] = useState<FilterMode>(() =>
    savedIds.length > 0 ? 'saved' : favoriteIds.length > 0 ? 'favorites' : 'all'
  );
  const [category, setCategory] = useState<TipCategory | 'all'>('all');
  const [query, setQuery] = useState('');

  const filteredTips = useMemo(() => {
    const q = query.trim().toLowerCase();
    return TIPS_LIBRARY.filter((tip) => {
      if (filter === 'saved' && !savedIds.includes(tip.id)) return false;
      if (filter === 'favorites' && !favoriteIds.includes(tip.id)) return false;
      if (category !== 'all' && tip.category !== category) return false;
      if (q && !tip.title.toLowerCase().includes(q) && !tip.body.toLowerCase().includes(q)) return false;
      return true;
    });
  }, [filter, category, query, savedIds, favoriteIds]);

  const shareTip = async (tip: Tip) => {
    const text = `CigMa: ${tip.title} — ${tip.body}`;
    if (navigator.share) {
      try {
        await navigator.share({ title: tip.title, text });
      } catch {
        // cancelled
      }
    } else if (navigator.clipboard) {
      await navigator.clipboard.writeText(text);
    }
  };

  return (
    <Sheet
      open={open}
      onClose={onClose}
      title="Tips library"
      subtitle={`${savedIds.length} saved, ${favoriteIds.length} favorited of ${TIPS_LIBRARY.length}`}
    >
      <div className="space-y-4">
        {/* Segmented filter */}
        <div className="surface-subtle rounded-full p-1 grid grid-cols-3 text-xs font-semibold">
          {(
            [
              ['saved', `Saved (${savedIds.length})`],
              ['favorites', `Liked (${favoriteIds.length})`],
              ['all', 'All tips']
            ] as const
          ).map(([id, label]) => (
            <button
              key={id}
              type="button"
              onClick={() => setFilter(id)}
              className={`min-h-[38px] rounded-full transition-colors tap-scale ${
                filter === id ? 'bg-[var(--accent)] text-[var(--accent-ink)]' : 'text-ink-2'
              }`}
            >
              {label}
            </button>
          ))}
        </div>

        {/* Search */}
        <div className="relative flex items-center">
          <Search className="w-4 h-4 absolute left-3.5 text-ink-3 pointer-events-none" />
          <input
            type="search"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Search cravings, coffee, stress..."
            className="field-input pl-10 py-2.5 text-sm"
          />
        </div>

        {/* Category pills */}
        <div className="flex gap-2 overflow-x-auto pb-1">
          <button
            type="button"
            onClick={() => setCategory('all')}
            className={`shrink-0 px-3.5 py-2 rounded-full text-xs font-semibold tap-scale ${
              category === 'all' ? 'bg-[var(--accent)] text-[var(--accent-ink)]' : 'surface-subtle text-ink-2'
            }`}
          >
            All topics
          </button>
          {(Object.keys(CATEGORY_LABELS) as TipCategory[]).map((cat) => (
            <button
              key={cat}
              type="button"
              onClick={() => setCategory(cat)}
              className={`shrink-0 px-3.5 py-2 rounded-full text-xs font-semibold tap-scale ${
                category === cat ? 'bg-[var(--accent)] text-[var(--accent-ink)]' : 'surface-subtle text-ink-2'
              }`}
            >
              {CATEGORY_LABELS[cat]}
            </button>
          ))}
        </div>

        {/* Tip list */}
        <div className="space-y-3">
          {filteredTips.length === 0 ? (
            <div className="surface-subtle rounded-3xl p-6 text-center space-y-2">
              <p className="text-sm font-semibold text-ink">Nothing here yet</p>
              <p className="text-xs text-ink-2">
                {filter === 'saved'
                  ? 'Tap the bookmark icon on any tip to keep it close for tough days.'
                  : filter === 'favorites'
                    ? 'Tap the heart icon on tips that click with you.'
                    : 'Try a different keyword or switch back to All topics.'}
              </p>
              {filter !== 'all' && (
                <button
                  type="button"
                  onClick={() => setFilter('all')}
                  className="mt-2 inline-flex items-center justify-center rounded-full btn-primary px-4 py-2 text-xs font-semibold"
                >
                  Browse all {TIPS_LIBRARY.length} tips
                </button>
              )}
            </div>
          ) : (
            filteredTips.slice(0, 60).map((tip) => {
              const fav = favoriteIds.includes(tip.id);
              const saved = savedIds.includes(tip.id);
              return (
                <article key={tip.id} className="surface-subtle rounded-3xl p-4 space-y-2">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-xs font-medium text-sage">{CATEGORY_LABELS[tip.category]}</span>
                    <div className="flex items-center -mr-2">
                      <button
                        type="button"
                        onClick={() => onToggleFavorite(tip.id)}
                        aria-label={fav ? 'Remove favorite' : 'Favorite tip'}
                        className={`w-10 h-10 rounded-full flex items-center justify-center tap-scale ${
                          fav ? 'text-clay' : 'text-ink-3'
                        }`}
                      >
                        <Heart className="w-4 h-4" fill={fav ? 'currentColor' : 'none'} />
                      </button>
                      <button
                        type="button"
                        onClick={() => onToggleSaved(tip.id)}
                        aria-label={saved ? 'Remove bookmark' : 'Save tip'}
                        className={`w-10 h-10 rounded-full flex items-center justify-center tap-scale ${
                          saved ? 'text-sage' : 'text-ink-3'
                        }`}
                      >
                        <Bookmark className="w-4 h-4" fill={saved ? 'currentColor' : 'none'} />
                      </button>
                      <button
                        type="button"
                        onClick={() => shareTip(tip)}
                        aria-label="Share tip"
                        className="w-10 h-10 rounded-full flex items-center justify-center text-ink-3 tap-scale"
                      >
                        <Share2 className="w-4 h-4" />
                      </button>
                    </div>
                  </div>
                  <h3 className="font-display text-base font-semibold text-ink leading-snug">{tip.title}</h3>
                  <p className="text-xs text-ink-2 leading-relaxed">{tip.body}</p>
                </article>
              );
            })
          )}
          {filteredTips.length > 60 && (
            <p className="text-xs text-center text-ink-3 pt-1">
              Showing first 60 matches — use search or topics to narrow down.
            </p>
          )}
        </div>
      </div>
    </Sheet>
  );
}
