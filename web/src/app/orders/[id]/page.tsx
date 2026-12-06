import {Suspense} from 'react';
import {notFound} from 'next/navigation';
import {Layout, LayoutContent} from '@astryxdesign/core/Layout';
import {VStack, HStack} from '@astryxdesign/core/Stack';
import {List, ListItem} from '@astryxdesign/core/List';
import {Banner} from '@astryxdesign/core/Banner';
import {Heading} from '@astryxdesign/core/Heading';
import {Text} from '@astryxdesign/core/Text';
import {Button} from '@astryxdesign/core/Button';
import {apiGet, isId, type Order} from '@/lib/api';
import {money} from '@/lib/money';
import {upiLink} from '@/lib/upi';

const STATUS = {
  placed: {status: 'success', title: 'Order placed', description: 'The kitchen has your order.'},
  paid: {status: 'success', title: 'Paid', description: 'Thank you!'},
  cancelled: {status: 'warning', title: 'Order cancelled', description: 'Please ask a member of staff.'},
} as const;

async function OrderDetails({params}: {params: PageProps<'/orders/[id]'>['params']}) {
  const {id} = await params;
  const order = isId(id) ? await apiGet<Order>(`/orders/${id}`) : null;
  if (!order) notFound();
  const status = STATUS[order.status];

  return (
    <VStack gap={4}>
      <Banner status={status.status} title={status.title} description={status.description} />
      <List header={<Heading level={2}>{order.table ?? 'Your order'}</Heading>} hasDividers edge="flush">
        {order.items.map((item, i) => (
          <ListItem
            key={i}
            label={`${item.quantity} × ${item.name}`}
            description={item.note || undefined}
            endContent={<Text>{money(item.quantity * item.unit_price_cents, order.currency)}</Text>}
          />
        ))}
      </List>
      <HStack hAlign="between">
        <Text weight="semibold">Total</Text>
        <Text weight="semibold">{money(order.total_cents, order.currency)}</Text>
      </HStack>
      {order.upi && (
        <VStack gap={2}>
          <Button
            label={`Pay ${money(order.total_cents, order.currency)} with UPI`}
            variant="primary"
            size="lg"
            href={upiLink(order.upi, order.total_cents, order.id)}
          />
          <Text type="supporting" color="secondary">
            Opens your UPI app. Once staff see the payment, this page shows it as paid.
          </Text>
          <Button label="Check payment status" variant="secondary" href={`/orders/${order.id}`} />
        </VStack>
      )}
    </VStack>
  );
}

export default function Page(props: PageProps<'/orders/[id]'>) {
  return (
    <Layout contentWidth={640} padding={4}>
      <LayoutContent>
        <Suspense fallback={<Text color="secondary">Loading your order…</Text>}>
          <OrderDetails params={props.params} />
        </Suspense>
      </LayoutContent>
    </Layout>
  );
}
