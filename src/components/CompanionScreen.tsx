import { useEffect, useRef, useState } from 'react';
import { Send, Volume2, VolumeX, AlertCircle } from 'lucide-react';
import { db, type ChatMessage, type UserProfile } from '../db';
import { en } from '../i18n/en';

interface Props {
  profile: UserProfile;
}

const CHIPS = ["I'm craving right now", 'I slipped up', 'I feel stressed', 'I need motivation'];
const CRISIS_REGEX = /\b(suicide|kill myself|self[- ]?harm|end my life|want to die|hurt myself)\b/i;

function localTherapistReply(text: string, profile: UserProfile): string {
  if (CRISIS_REGEX.test(text)) {
    return en.crisisBanner;
  }
  const lower = text.toLowerCase();
  if (lower.includes('crav')) {
    return `Take one slow breath, ${profile.name}. Cravings usually peak and fade within a few minutes. What happened right before this urge started?`;
  }
  if (lower.includes('slip') || lower.includes('smoked')) {
    return `Thanks for being honest. A slip does not erase the smoke-free hours your body already banked. What triggered that moment, and what can you do in the next ten minutes?`;
  }
  if (lower.includes('stress') || lower.includes('anxious') || lower.includes('overwhelm')) {
    return `It makes sense to want relief when stress builds up. Drop your shoulders and take one long exhale. What is weighing on you most right now?`;
  }
  if (lower.includes('motiv')) {
    return `Your reason for quitting: "${profile.whyQuitting}". Focus on this next hour. What is one small thing that already feels better since you started?`;
  }
  return `I hear you, ${profile.name}. Quitting takes adjustment. Do you want to talk through what triggered this, or try a short breathing exercise?`;
}

export function CompanionScreen({ profile }: Props) {
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [input, setInput] = useState('');
  const [sending, setSending] = useState(false);
  const [voiceOn, setVoiceOn] = useState(false);
  const [showCrisis, setShowCrisis] = useState(false);
  const bottomRef = useRef<HTMLDivElement>(null);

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
    utter.rate = 0.92;
    utter.pitch = 1.0;
    window.speechSynthesis.speak(utter);
  };

  const sendMessage = async (rawText: string) => {
    const content = rawText.trim();
    if (!content || sending) return;
    setInput('');
    setSending(true);

    try {
      const isCrisis = CRISIS_REGEX.test(content);
      if (isCrisis) setShowCrisis(true);

      const userMsg: ChatMessage = { role: 'user', content, createdAt: new Date().toISOString() };
      const userId = await db.chatMessages.add(userMsg);
      setMessages((prev) => [...prev, { ...userMsg, id: userId }]);

      let reply = '';
      if (isCrisis) {
        reply = en.crisisBanner;
      } else {
        const controller = new AbortController();
        const timeoutId = setTimeout(() => controller.abort(), 1500);
        try {
          const res = await fetch('/api/chat', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            signal: controller.signal,
            body: JSON.stringify({
              message: content,
              context: { name: profile.name, whyQuitting: profile.whyQuitting, approach: profile.approach }
            })
          });
          if (res.ok) {
            const data = await res.json();
            reply = data.reply || localTherapistReply(content, profile);
          } else {
            reply = localTherapistReply(content, profile);
          }
        } catch {
          reply = localTherapistReply(content, profile);
        } finally {
          clearTimeout(timeoutId);
        }
      }

      const botMsg: ChatMessage = { role: 'assistant', content: reply, createdAt: new Date().toISOString() };
      const botId = await db.chatMessages.add(botMsg);
      setMessages((prev) => [...prev, { ...botMsg, id: botId }]);
      speak(reply);
    } finally {
      setSending(false);
    }
  };

  return (
    <div className="flex flex-col min-h-[calc(100dvh-120px)]">
      <header className="pt-2 pb-3 flex items-center justify-between">
        <div>
          <h1 className="text-2xl font-extrabold tracking-tight">Calm Companion</h1>
          <p className="text-xs text-[#5a7068] dark:text-[#9cb2a9]">Gentle CBT & motivational support</p>
        </div>
        <button
          type="button"
          onClick={() => setVoiceOn((v) => !v)}
          aria-label={voiceOn ? 'Mute voice replies' : 'Enable voice replies'}
          className={`w-11 h-11 rounded-2xl flex items-center justify-center tap-scale ${
            voiceOn ? 'bg-[#5a8272] text-white' : 'bg-white dark:bg-[#1c2623]'
          }`}
        >
          {voiceOn ? <Volume2 className="w-5 h-5" /> : <VolumeX className="w-5 h-5" />}
        </button>
      </header>

      <div className="rounded-2xl bg-[#f1e8dc]/80 dark:bg-[#26231e] px-3.5 py-2.5 text-[11px] text-[#5e5242] dark:text-[#d1c5b4] leading-snug mb-3">
        {en.disclaimer}
      </div>

      {showCrisis && (
        <div className="rounded-2xl bg-rose-100 dark:bg-rose-950/60 border border-rose-300 dark:border-rose-800 p-3.5 text-xs text-rose-900 dark:text-rose-100 mb-3 flex gap-2">
          <AlertCircle className="w-5 h-5 shrink-0 mt-0.5" />
          <div>{en.crisisBanner}</div>
        </div>
      )}

      {/* Quick-start chips */}
      <div className="flex gap-2 overflow-x-auto pb-2 shrink-0">
        {CHIPS.map((chip) => (
          <button
            key={chip}
            type="button"
            onClick={() => sendMessage(chip)}
            className="shrink-0 rounded-full bg-white dark:bg-[#1c2623] border border-[#6b9080]/30 px-3.5 py-2 text-xs font-bold tap-scale"
          >
            {chip}
          </button>
        ))}
      </div>

      {/* Chat history */}
      <div className="flex-1 overflow-y-auto space-y-3 py-2 pr-1">
        {messages.length === 0 && (
          <div className="rounded-[28px] calm-gradient p-5 text-center space-y-3 border border-[#5d7666]/15 dark:border-white/10">
            <img
              src={`${import.meta.env.BASE_URL}illustrations/companion-tea.svg`}
              alt="Hand-drawn ceramic teacup with chamomile steam"
              className="w-36 h-24 mx-auto object-contain handdrawn-img"
            />
            <p className="text-sm text-[#354740] dark:text-[#cfe0d9] leading-relaxed">
              Hi {profile.name}. Whenever a craving, rough mood, or question comes up, I am here to listen without judgment. Tap a chip above or write whatever is on your mind.
            </p>
          </div>
        )}
        {messages.map((m) => (
          <div key={m.id} className={`flex ${m.role === 'user' ? 'justify-end' : 'justify-start'}`}>
            <div
              className={`max-w-[85%] rounded-3xl px-4 py-3 text-sm leading-relaxed ${
                m.role === 'user'
                  ? 'bg-[#5a8272] text-white rounded-br-md'
                  : 'bg-white dark:bg-[#1c2623] border border-black/5 dark:border-white/10 rounded-bl-md'
              }`}
            >
              {m.content}
            </div>
          </div>
        ))}
        {sending && (
          <div className="flex justify-start">
            <div className="rounded-3xl rounded-bl-md bg-white/80 dark:bg-[#1c2623] px-4 py-3 text-xs text-[#5a7068] dark:text-[#9cb2a9]">
              Thinking...
            </div>
          </div>
        )}
        <div ref={bottomRef} />
      </div>

      {/* Input */}
      <form
        onSubmit={(e) => {
          e.preventDefault();
          sendMessage(input);
        }}
        className="pt-2 flex gap-2 shrink-0"
      >
        <input
          type="text"
          value={input}
          onChange={(e) => setInput(e.target.value)}
          placeholder="Share what you're feeling..."
          className="flex-1 rounded-2xl bg-white dark:bg-[#1c2623] px-4 py-3 text-sm outline-none border border-black/5 dark:border-white/10 focus:ring-2 focus:ring-[#6b9080]"
        />
        <button
          type="submit"
          disabled={sending || !input.trim()}
          aria-label="Send message"
          className="w-12 rounded-2xl bg-[#5a8272] text-white flex items-center justify-center disabled:opacity-40 tap-scale"
        >
          <Send className="w-5 h-5" />
        </button>
      </form>
    </div>
  );
}
