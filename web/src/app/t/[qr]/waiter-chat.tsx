'use client';

import {useState} from 'react';
import {BottomSheet} from '@astryxdesign/core/BottomSheet';
import {VStack} from '@astryxdesign/core/Stack';
import {
  ChatComposer,
  ChatDictationButton,
  ChatMessage,
  ChatMessageBubble,
  ChatMessageList,
  useChatDictation,
} from '@astryxdesign/core/Chat';
import type {Cart} from '@/lib/cart';
import {speak, stopSpeaking, unlockAudio, warmUpVoice} from '@/lib/voice';
import {askWaiter, type ChatTurn} from './waiter';

const GREETING = "Hi! I'm your waiter. Ask me about the menu, or tell me what you'd like and I'll add it to your order.";

export function WaiterChat({
  qr,
  cart,
  onCart,
  isOpen,
  onOpenChange,
}: {
  qr: string;
  cart: Cart;
  onCart: (cart: Cart) => void;
  isOpen: boolean;
  onOpenChange: (isOpen: boolean) => void;
}) {
  const [turns, setTurns] = useState<ChatTurn[]>([]);
  const [draft, setDraft] = useState('');
  const [isWaiting, setIsWaiting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function send(text: string, byVoice: boolean) {
    text = text.trim();
    if (!text || isWaiting) return;
    const history: ChatTurn[] = [...turns, {role: 'user', text}];
    setTurns(history);
    setDraft('');
    setError(null);
    setIsWaiting(true);
    const result = await askWaiter(qr, history, cart);
    setIsWaiting(false);
    if ('error' in result) {
      setTurns(turns); // drop the unanswered message so turns keep alternating
      setDraft(text);
      setError(result.error);
      return;
    }
    setTurns([...history, {role: 'assistant', text: result.reply}]);
    onCart(result.cart);
    if (byVoice) void speak(qr, result.reply);
  }

  // One spoken sentence at a time, sent as soon as the guest stops talking.
  const dictation = useChatDictation({
    continuous: false,
    interimResults: false,
    onStart: () => {
      unlockAudio();
      stopSpeaking(); // don't talk over the guest
      warmUpVoice(qr); // have the voice ready by the time the waiter answers
    },
    onResult: text => send(text, true),
    onError: e => setError(e.error === 'not-allowed' ? 'Allow the microphone to talk to the waiter, or type instead.' : 'Sorry, I could not hear that. Please try again.'),
  });

  return (
    <BottomSheet
      label="Ask the waiter"
      isOpen={isOpen}
      onOpenChange={open => {
        if (!open) stopSpeaking();
        onOpenChange(open);
      }}
      height="tall"
      padding={4}>
      <VStack gap={4}>
        <ChatMessageList gap={3}>
          <ChatMessage sender="assistant" name="Waiter">
            <ChatMessageBubble>{GREETING}</ChatMessageBubble>
          </ChatMessage>
          {turns.map((t, i) => (
            <ChatMessage key={i} sender={t.role} name={t.role === 'assistant' ? 'Waiter' : undefined}>
              <ChatMessageBubble>{t.text}</ChatMessageBubble>
            </ChatMessage>
          ))}
          {isWaiting && (
            <ChatMessage sender="assistant" name="Waiter">
              <ChatMessageBubble variant="ghost">…</ChatMessageBubble>
            </ChatMessage>
          )}
        </ChatMessageList>
        <ChatComposer
          value={draft}
          onChange={setDraft}
          onSubmit={value => send(value, false)}
          placeholder="Ask about a dish or order…"
          isDisabled={isWaiting}
          sendActions={<ChatDictationButton dictation={dictation} label="Talk to the waiter" />}
          status={error ? {type: 'error', message: error} : undefined}
        />
      </VStack>
    </BottomSheet>
  );
}
