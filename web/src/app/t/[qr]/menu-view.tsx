'use client';

import {useState} from 'react';
import {useRouter} from 'next/navigation';
import {Layout, LayoutContent, LayoutFooter, LayoutHeader} from '@astryxdesign/core/Layout';
import {HStack, VStack} from '@astryxdesign/core/Stack';
import {List, ListItem} from '@astryxdesign/core/List';
import {Heading} from '@astryxdesign/core/Heading';
import {Text} from '@astryxdesign/core/Text';
import {Button} from '@astryxdesign/core/Button';
import {Banner} from '@astryxdesign/core/Banner';
import type {Menu, MenuItem} from '@/lib/api';
import {MAX_QTY, type Cart} from '@/lib/cart';
import {money} from '@/lib/money';
import {unlockAudio} from '@/lib/voice';
import {placeOrder} from './actions';
import {WaiterChat} from './waiter-chat';

export function MenuView({qr, menu}: {qr: string; menu: Menu}) {
  const router = useRouter();
  const [cart, setCart] = useState<Cart>({});
  const [isWaiterOpen, setIsWaiterOpen] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const items = menu.categories.flatMap(c => c.items);
  const lines = items.filter(i => cart[i.id]).map(i => ({item: i, quantity: cart[i.id]}));
  const count = lines.reduce((n, l) => n + l.quantity, 0);
  const total = lines.reduce((sum, l) => sum + l.quantity * l.item.price_cents, 0);

  const change = (id: number, by: number) =>
    setCart(c => ({...c, [id]: Math.min(MAX_QTY, Math.max(0, (c[id] ?? 0) + by))}));

  async function submit() {
    setError(null);
    const result = await placeOrder(qr, lines.map(l => ({menu_item_id: l.item.id, quantity: l.quantity})));
    if ('error' in result) setError(result.error);
    else router.push(`/orders/${result.id}`);
  }

  return (
    <Layout
      contentWidth={640}
      padding={4}
      defaultHasDividers
      header={
        <LayoutHeader>
          <HStack gap={3} vAlign="center" hAlign="between">
            <VStack gap={0.5}>
              <Heading level={1}>{menu.restaurant}</Heading>
              <Text color="secondary">{menu.table}</Text>
            </VStack>
            <Button
              label="Ask the waiter"
              variant="primary"
              onClick={() => {
                unlockAudio(); // a tap lets the waiter's voice play later on phones
                setIsWaiterOpen(true);
              }}
            />
          </HStack>
          <WaiterChat qr={qr} cart={cart} onCart={setCart} isOpen={isWaiterOpen} onOpenChange={setIsWaiterOpen} />
        </LayoutHeader>
      }
      content={
        <LayoutContent label="Menu">
          {menu.categories.length === 0 ? (
            <Text color="secondary">Nothing is available to order right now.</Text>
          ) : (
            <VStack gap={6}>
              {menu.categories.map(category => (
                <List key={category.id} header={<Heading level={2}>{category.name}</Heading>} hasDividers edge="flush">
                  {category.items.map(item => (
                    <MenuRow key={item.id} item={item} currency={menu.currency} quantity={cart[item.id] ?? 0} onChange={by => change(item.id, by)} />
                  ))}
                </List>
              ))}
            </VStack>
          )}
        </LayoutContent>
      }
      footer={
        count > 0 ? (
          <LayoutFooter label="Your order">
            <VStack gap={3}>
              {error && <Banner status="error" title={error} />}
              <HStack gap={3} vAlign="center" hAlign="between">
                <VStack gap={0}>
                  <Text type="supporting" color="secondary">
                    {count} {count === 1 ? 'item' : 'items'}
                  </Text>
                  <Text weight="semibold">{money(total, menu.currency)}</Text>
                </VStack>
                <Button label="Place order" variant="primary" size="lg" clickAction={submit} />
              </HStack>
            </VStack>
          </LayoutFooter>
        ) : undefined
      }
    />
  );
}

function MenuRow({item, currency, quantity, onChange}: {item: MenuItem; currency: string; quantity: number; onChange: (by: number) => void}) {
  return (
    <ListItem
      align="start"
      label={<Text weight="semibold">{item.name}</Text>}
      description={
        <VStack gap={1}>
          {item.description && (
            <Text type="supporting" color="secondary">
              {item.description}
            </Text>
          )}
          <Text>{money(item.price_cents, currency)}</Text>
        </VStack>
      }
      endContent={
        quantity === 0 ? (
          <Button label={`Add ${item.name}`} onClick={() => onChange(1)}>
            Add
          </Button>
        ) : (
          <HStack gap={2} vAlign="center">
            <Button label={`Remove one ${item.name}`} onClick={() => onChange(-1)}>
              −
            </Button>
            <Text weight="semibold" aria-live="polite">
              {quantity}
            </Text>
            <Button label={`Add one more ${item.name}`} isDisabled={quantity >= MAX_QTY} onClick={() => onChange(1)}>
              +
            </Button>
          </HStack>
        )
      }
    />
  );
}
