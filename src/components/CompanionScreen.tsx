import { useEffect, useRef, useState } from 'react';
import { AlertCircle, ArrowLeft, Send, Trash2, Volume2, VolumeX, Wind } from 'lucide-react';
import { useLiveQuery } from 'dexie-react-hooks';
import { db, type ChatMessage, type DailyLog, type UserProfile } from '../db';
import { buildOfflineCoachReply, CRISIS_REGEX } from '../lib/cbtCoach';
import { toLocalDateKey } from '../lib/dates';
import { generateDailyCutdownPlan } from '../lib/planGenerator';
import { calculateQuitStats } from '../lib/stats';
import { en } from '../i18n/en';

const EMPTY_LOGS: DailyLog[] = [];

const DEFAULT_CHIPS = [
  'Ride a craving',
  'Play the tape forward',
  'I slipped up',
  'I feel stressed',
  'Remind me why I started'
];

interface Props {
  profile: UserProfile;
  onBack?: () => void;
  onOpenSos?: () => void;
}

export function CompanionScreen({ profile, onBack, onOpenSos }: Props) {
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [followUps, setFollowUps] = useState<string[]>(DEFAULT_CHIPS);
  const [input, setInput] = useState('');
  const [sending, setSending] = useState(false);
  const [voiceOn, setVoiceOn] = useState(false);
  const [showCrisis, setShowCrisis] = useState(false);
  const bottomRef = useRef<HTMLDivElement>(null);

  const today = toLocalDateKey();
  const dailyLogs = useLiveQuery(() => db.dailyLogs.toArray(), [], EMPTY_LOGS);
  const todayLog = useLiveQuery(() => db.dailyLogs.get(today), [today]);

  useEffect(() => {
    let active = true;
    db.chatMessages
      .orderBy('createdAt')
      .toArray()
      .then((rows) => {
        if (active) setMessages(rows);
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, []);

  useEffect(() => {
    if (messages.length > 0) {
      bottomRef.current?.scrollIntoView({ behavior: 'smooth' });
    }
  }, [messages.length]);

  const speak = (text: string) => {
    if (!voiceOn || typeof window === 'undefined' || !('speechSynthesis' in window)) return;
    window.speechSynthesis.cancel();
    const utter = new SpeechSynthesisUtterance(text);
    utter.rate = 0.94;
    utter.pitch = 1.0;
    window.speechSynthesis.speak(utter);
  };

  const clearHistory = async () => {
    if (!messages.length) return;
    if (!window.confirm('Clear this conversation history?')) return;
    await db.chatMessages.clear();
    setMessages([]);
    setFollowUps(DEFAULT_CHIPS);
    setShowCrisis(false);
  };

  const sendMessage = async (rawText: string) => {
    const content = rawText.trim();
    if (!content || sending) return;

    if (content.toLowerCase().includes('open sos') && onOpenSos) {
      onOpenSos();
      return;
    }

    setInput('');
    setSending(true);

    try {
      const now = new Date();
      const stats = calculateQuitStats(profile, now, dailyLogs);
      const cutdown = generateDailyCutdownPlan(
        profile.quitDate,
        profile.cigarettesPerDay,
        now,
        profile.customDailyLimits,
        profile.approach
      );
      const dailyLimit = cutdown.find((d) => d.isToday)?.limit ?? 0;
      const usedToday = todayLog?.smoked ? todayLog.count : 0;

      const userMsg: ChatMessage = { role: 'user', content, createdAt: now.toISOString() };
      const userId = await db.chatMessages.add(userMsg);
      const nextHistory = [...messages, { ...userMsg, id: userId }];
      setMessages(nextHistory);

      const offline = buildOfflineCoachReply(content, {
        profile,
        stats,
        history: nextHistory,
        usedToday,
        dailyLimit
      });

      let replyText = offline.text;
      const isCrisis = CRISIS_REGEX.test(content) || offline.isCrisis;
      if (isCrisis) {
        setShowCrisis(true);
      } else {
        // Attempt optional backend LLM proxy if reachable; fall back to offline CBT engine cleanly.
        const controller = new AbortController();
        const timeoutId = setTimeout(() => controller.abort(), 1400);
        try {
          const res = await fetch('/api/chat', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            signal: controller.signal,
            body: JSON.stringify({
              message: content,
              context: {
                name: profile.name,
                whyQuitting: profile.whyQuitting,
                approach: profile.approach
              }
            })
          });
          if (res.ok) {
            const data = (await res.json()) as { reply?: string };
            if (data.reply) replyText = data.reply;
          }
        } catch {
          // Offline CBT coach handles reply seamlessly
        } finally {
          clearTimeout(timeoutId);
        }
      }

      const botMsg: ChatMessage = {
        role: 'assistant',
        content: replyText,
        createdAt: new Date().toISOString()
      };
      const botId = await db.chatMessages.add(botMsg);
      setMessages((prev) => [...prev, { ...botMsg, id: botId }]);
      if (offline.followUps.length > 0) setFollowUps(offline.followUps);
      speak(replyText);
    } finally {
      setSending(false);
    }
  };

  return (
    <div className="flex flex-col min-h-[calc(100dvh-124px)]">
      <header className="pt-2 pb-3 flex items-center justify-between gap-2">
        <div className="flex items-center gap-3 min-w-0">
          {onBack && (
            <button
              type="button"
              onClick={onBack}
              aria-label="Back"
              className="w-11 h-11 rounded-full surface-card flex items-center justify-center tap-scale shrink-0"
            >
              <ArrowLeft className="w-5 h-5 text-ink" />
            </button>
          )}
          <div className="min-w-0">
            <h1 className="text-xl font-semibold text-ink whitespace-nowrap">Companion</h1>
            <p className="text-xs text-ink-2 truncate">Private CBT coach</p>
          </div>
        </div>
        <div className="flex items-center gap-1.5 shrink-0">
          {onOpenSos && (
            <button
              type="button"
              onClick={onOpenSos}
              aria-label="Open SOS breathing"
              className="w-11 h-11 rounded-full surface-card flex items-center justify-center text-sage tap-scale"
            >
              <Wind className="w-4 h-4" />
            </button>
          )}
          <button
            type="button"
            onClick={() => setVoiceOn((v) => !v)}
            aria-label={voiceOn ? 'Mute voice replies' : 'Read replies aloud'}
            className={`w-11 h-11 rounded-full flex items-center justify-center tap-scale ${
              voiceOn ? 'btn-primary' : 'surface-card text-ink-2'
            }`}
          >
            {voiceOn ? <Volume2 className="w-4 h-4" /> : <VolumeX className="w-4 h-4" />}
          </button>
          {messages.length > 0 && (
            <button
              type="button"
              onClick={clearHistory}
              aria-label="Clear chat"
              className="w-11 h-11 rounded-full surface-card flex items-center justify-center text-ink-3 hover:text-clay tap-scale"
            >
              <Trash2 className="w-4 h-4" />
            </button>
          )}
        </div>
      </header>

      <div className="rounded-2xl surface-subtle border border-hairline px-3.5 py-2.5 text-[11px] text-ink-2 leading-snug mb-3">
        {en.disclaimer}
      </div>

      {showCrisis && (
        <div className="rounded-2xl bg-clay-soft border border-[var(--clay)]/30 p-3.5 text-xs text-[var(--clay-ink)] mb-3 flex gap-2.5">
          <AlertCircle className="w-5 h-5 shrink-0 mt-0.5 text-clay" />
          <div className="leading-relaxed">{en.crisisBanner}</div>
        </div>
      )}

      {/* Guided CBT Prompt Chips */}
      <div className="flex gap-2 overflow-x-auto pb-2 shrink-0">
        {followUps.map((chip) => (
          <button
            key={chip}
            type="button"
            onClick={() => sendMessage(chip)}
            className="shrink-0 min-h-[38px] rounded-full surface-card px-3.5 py-1.5 text-xs font-semibold text-ink tap-scale"
          >
            {chip}
          </button>
        ))}
      </div>

      {/* Chat Messages */}
      <div className="flex-1 overflow-y-auto space-y-3 py-2 pr-0.5">
        {messages.length === 0 && (
          <div className="rounded-3xl surface-hero p-6 text-center space-y-3">
            <img
              src={`${import.meta.env.BASE_URL}illustrations/companion-tea.svg`}
              alt="Warm teacup illustration"
              className="w-32 h-20 mx-auto object-contain handdrawn-img"
            />
            <p className="text-sm text-ink-2 leading-relaxed">
              Hi {profile.name}. Tap a prompt above to surf a craving, play the tape forward, or unpack a tough trigger—works completely offline.
            </p>
          </div>
        )}
        {messages.map((m) => (
          <div key={m.id} className={`flex ${m.role === 'user' ? 'justify-end' : 'justify-start'}`}>
            <div
              className={`max-w-[85%] rounded-3xl px-4 py-3 text-sm leading-relaxed ${
                m.role === 'user'
                  ? 'bg-[var(--accent)] text-[var(--accent-ink)] rounded-br-md'
                  : 'surface-card text-ink rounded-bl-md'
              }`}
            >
              {m.content}
            </div>
          </div>
        ))}
        {sending && (
          <div className="flex justify-start">
            <div className="rounded-3xl rounded-bl-md surface-card px-4 py-3 text-xs text-ink-2">
              Thinking...
            </div>
          </div>
        )}
        <div ref={bottomRef} />
      </div>

      {/* Composer */}
      <form
        onSubmit={(e) => {
          e.preventDefault();
          sendMessage(input);
        }}
        className="pt-2.5 flex gap-2 shrink-0"
      >
        <input
          type="text"
          value={input}
          onChange={(e) => setInput(e.target.value)}
          placeholder="Tell me what's coming up..."
          className="field-input flex-1 text-sm"
        />
        <button
          type="submit"
          disabled={sending || !input.trim()}
          aria-label="Send message"
          className="w-12 min-h-[46px] rounded-2xl btn-primary flex items-center justify-center disabled:opacity-40 shrink-0"
        >
          <Send className="w-4 h-4" />
        </button>
      </form>
    </div>
  );
}
