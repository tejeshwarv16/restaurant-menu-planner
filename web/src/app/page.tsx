import {Suspense} from 'react';
import {Layout, LayoutContent} from '@astryxdesign/core/Layout';
import {VStack} from '@astryxdesign/core/Stack';
import {Card} from '@astryxdesign/core/Card';
import {Heading} from '@astryxdesign/core/Heading';
import {Text} from '@astryxdesign/core/Text';
import {connection} from 'next/server';
import {API_URL} from '@/lib/api';

async function getStatus() {
  await connection(); // per request, never at build time
  try {
    const res = await fetch(`${API_URL}/health`, {
      signal: AbortSignal.timeout(3000),
    });
    const {db} = (await res.json()) as {db: string};
    return db === 'ok' ? 'API and database: up' : 'API up, database unreachable';
  } catch {
    return 'API unreachable (is it running? check API_URL)';
  }
}

async function Status() {
  return <Text weight="semibold">{await getStatus()}</Text>;
}

export default function Home() {
  return (
    <Layout contentWidth={640} padding={4}>
      <LayoutContent>
        <VStack gap={4}>
          <Heading level={1}>Restaurant Menu Planner</Heading>
          <Card>
            <VStack gap={2}>
              <Heading level={3}>Status</Heading>
              <Suspense fallback={<Text color="secondary">Checking API…</Text>}>
                <Status />
              </Suspense>
            </VStack>
          </Card>
        </VStack>
      </LayoutContent>
    </Layout>
  );
}
