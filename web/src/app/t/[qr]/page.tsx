import {Suspense} from 'react';
import {notFound} from 'next/navigation';
import {Layout, LayoutContent} from '@astryxdesign/core/Layout';
import {Text} from '@astryxdesign/core/Text';
import {apiGet, isId, type Menu} from '@/lib/api';
import {MenuView} from './menu-view';

async function TableMenu({params}: {params: PageProps<'/t/[qr]'>['params']}) {
  const {qr} = await params;
  const menu = isId(qr) ? await apiGet<Menu>(`/tables/${qr}/menu`) : null;
  if (!menu) notFound();
  return <MenuView qr={qr} menu={menu} />;
}

export default function Page(props: PageProps<'/t/[qr]'>) {
  return (
    <Suspense
      fallback={
        <Layout contentWidth={640} padding={4}>
          <LayoutContent>
            <Text color="secondary">Loading the menu…</Text>
          </LayoutContent>
        </Layout>
      }>
      <TableMenu params={props.params} />
    </Suspense>
  );
}
