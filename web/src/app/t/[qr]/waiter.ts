'use server';

import Anthropic from '@anthropic-ai/sdk';
import {apiGet, isId, type Menu} from '@/lib/api';
import {applyCartChanges, cleanCart, type Cart} from '@/lib/cart';
import {money} from '@/lib/money';

// Reads ANTHROPIC_API_KEY from the environment.
const client = new Anthropic();
// Haiku: fast and cheap, plenty for menu chat. Set WAITER_MODEL to use a bigger model.
const MODEL = process.env.WAITER_MODEL || 'claude-haiku-5-5';
// Server-side refusal fallback exists on Opus/Sonnet/Fable, not on Haiku.
const FALLBACK = MODEL.startsWith('claude-haiku') ? {} : {betas: ['server-side-fallback-2026-07-01'], fallbacks: 'default' as const};

const MAX_TURNS = 40;
const MAX_CHARS = 1000;
const MAX_TOOL_ROUNDS = 4;

export type ChatTurn = {role: 'user' | 'assistant'; text: string};
export type WaiterResult = {reply: string; cart: Cart} | {error: string};

const TOOLS: Anthropic.Beta.BetaTool[] = [
  {
    name: 'update_cart',
    description:
      "Change the guest's cart. Each change sets an item's total quantity (not an increment); quantity 0 removes it. Only use ids from the menu. The guest still taps Place order to send the order.",
    strict: true,
    input_schema: {
      type: 'object',
      additionalProperties: false,
      required: ['changes'],
      properties: {
        changes: {
          type: 'array',
          items: {
            type: 'object',
            additionalProperties: false,
            required: ['menu_item_id', 'quantity'],
            properties: {
              menu_item_id: {type: 'integer', description: 'The #id from the menu'},
              quantity: {type: 'integer', description: 'New total quantity, 0 to 99'},
            },
          },
        },
      },
    },
  },
];

function systemPrompt(menu: Menu): string {
  const lines = menu.categories.flatMap(c => [
    `## ${c.name}`,
    ...c.items.map(i => `#${i.id} ${i.name}, ${money(i.price_cents, menu.currency)}${i.description ? `: ${i.description}` : ''}`),
  ]);
  return `You are the waiter at ${menu.restaurant}, talking with a guest at ${menu.table} through their phone. They may type or speak, and your replies may be read aloud.

How to talk:
- Warm, brief and natural, like a good waiter: one to three short sentences. Plain text only, no lists or markdown.
- Reply in the language the guest uses.
- Stay on the meal: the menu, recommendations, and their order. Politely steer anything else back.

What you know:
- Only the menu below. Never invent dishes, prices, ingredients or availability.
- Descriptions are all you know about a dish. For allergies or anything the description doesn't say, say you can't be sure and suggest asking a member of staff.

Orders:
- When the guest wants to add, change or remove something, call update_cart, then say what changed. If a request is ambiguous (which dish? how many?), ask instead of guessing.
- The guest sends the order by tapping "Place order"; you cannot send it yourself. When they seem done, remind them to tap it.
- Each turn, a system note tells you the cart as it is right now; the guest may have changed it by hand.

Menu (#id name, price: description):
${lines.join('\n')}`;
}

const describeCart = (cart: Cart, menu: Menu) => {
  const byId = new Map(menu.categories.flatMap(c => c.items).map(i => [i.id, i]));
  const lines = Object.entries(cart).map(([id, qty]) => `${qty} x #${id} ${byId.get(Number(id))?.name}`);
  return lines.length ? `Current cart: ${lines.join('; ')}.` : 'Current cart: empty.';
};

/** Public endpoint (any POST can reach it): inputs are bounded and the model can only change the cart. */
export async function askWaiter(qr: string, history: ChatTurn[], cartIn: Cart): Promise<WaiterResult> {
  const valid =
    isId(qr) &&
    Array.isArray(history) &&
    history.length > 0 &&
    history.length <= MAX_TURNS &&
    history.every(
      (t, i) =>
        t?.role === (i % 2 === 0 ? 'user' : 'assistant') && typeof t.text === 'string' && t.text.trim() !== '' && t.text.length <= MAX_CHARS,
    ) &&
    history.length % 2 === 1; // ends with the guest's message
  if (!valid) return {error: 'That message could not be sent. Please try a shorter one.'};

  try {
    const menu = await apiGet<Menu>(`/tables/${qr}/menu`);
    if (!menu) return {error: 'This table link is not valid.'};
    const available = new Set(menu.categories.flatMap(c => c.items.map(i => i.id)));
    let cart = cleanCart(cartIn, available);

    const messages: Anthropic.Beta.BetaMessageParam[] = [
      ...history.map(t => ({role: t.role, content: t.text})),
      {role: 'system', content: describeCart(cart, menu)},
    ];
    const system = systemPrompt(menu);

    for (let round = 0; round < MAX_TOOL_ROUNDS; round++) {
      const res = await client.beta.messages.create({
        model: MODEL,
        max_tokens: 8000,
        output_config: {effort: 'low'}, // chat: short replies, latency matters more than depth
        cache_control: {type: 'ephemeral'},
        system,
        tools: TOOLS,
        messages,
        ...FALLBACK,
      });

      if (res.stop_reason === 'refusal') {
        return {reply: "Sorry, I can't help with that one. A member of staff will be happy to.", cart};
      }
      const toolUses = res.content.filter((b): b is Anthropic.Beta.BetaToolUseBlock => b.type === 'tool_use');
      if (res.stop_reason !== 'tool_use' || toolUses.length === 0) {
        const reply = res.content
          .filter((b): b is Anthropic.Beta.BetaTextBlock => b.type === 'text')
          .map(b => b.text)
          .join(' ')
          .trim();
        return {reply: reply || 'Sorry, could you say that again?', cart};
      }

      messages.push({role: 'assistant', content: res.content});
      messages.push({
        role: 'user',
        content: toolUses.map(t => {
          const result = t.name === 'update_cart' ? applyCartChanges(cart, t.input, available) : {error: `unknown tool ${t.name}`};
          if ('cart' in result) cart = result.cart;
          return {
            type: 'tool_result' as const,
            tool_use_id: t.id,
            content: 'cart' in result ? describeCart(cart, menu) : result.error,
            is_error: 'error' in result,
          };
        }),
      });
    }
    return {reply: "I've updated your order. Anything else?", cart};
  } catch (err) {
    console.error('waiter failed', err);
    return {error: 'The waiter is not available right now. You can still order from the menu.'};
  }
}
