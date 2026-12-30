import { createServer, type ServerResponse } from 'node:http';
import type { AddressInfo } from 'node:net';
import { test, expect, type WebSocketRoute } from '@playwright/test';

// Regression test for https://github.com/qlever-dev/qlue-ui/issues/167
// The final result size comes with the `meta` block at the end of the response.
// Runtime information that is processed after it must not overwrite it.
test('late runtime information does not overwrite the final result size', async ({ page }) => {
  // NOTE: a fake QLever, which lets the test decide when each part of the
  // response is sent. Only queries with a `Query-Id` come from the execution.
  let onQuery!: (response: ServerResponse) => void;
  const queryReceived = new Promise<ServerResponse>((resolve) => {
    onQuery = resolve;
  });
  const server = createServer((request, response) => {
    response.setHeader('Access-Control-Allow-Origin', '*');
    response.setHeader('Access-Control-Allow-Headers', '*');
    if (request.method === 'POST' && request.headers['query-id']) {
      response.setHeader('Content-Type', 'application/sparql-results+json');
      onQuery(response);
    } else {
      response.end();
    }
  });
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  const { port } = server.address() as AddressInfo;

  await page.route('**/ui-api/endpoints/', async (route) => {
    const response = await route.fetch();
    const endpoints = await response.json();
    endpoints.test.engine = 'QLever';
    endpoints.test.url = `http://127.0.0.1:${port}/`;
    await route.fulfill({ response, json: endpoints });
  });
  let socket!: WebSocketRoute;
  await page.routeWebSocket(/\/watch\//, (ws) => {
    socket = ws;
  });
  const sendRuntimeInformation = (resultRows: number) =>
    socket.send(
      JSON.stringify({
        cache_status: 'computed',
        children: [],
        column_names: ['?s'],
        description: 'Sort',
        details: null,
        estimated_column_multiplicities: [],
        estimated_operation_cost: 1,
        estimated_size: 1,
        estimated_total_cost: 1,
        operation_time: 1,
        original_operation_time: 0,
        original_total_time: 0,
        result_cols: 1,
        result_rows: resultRows,
        status: 'fully materialized in progress',
        total_time: 1,
      })
    );

  await page.goto('./test');
  await expect(page.locator('#loadingScreen')).toHaveCount(0, { timeout: 15000 });
  await page.evaluate(() => (window as any).__editor.setContent('SELECT * WHERE { ?s ?p ?o }'));
  await page.click('#executeButton');
  const response = await queryReceived;

  // The size is updated live while the query is running.
  sendRuntimeInformation(7);
  await expect(page.locator('#resultSize')).toHaveText('7');

  // The final size arrives, but the response is not complete yet.
  response.write(
    JSON.stringify({
      head: { vars: ['s'] },
      results: { bindings: [{ s: { type: 'literal', value: 'a' } }] },
      meta: { 'query-time-ms': 1, 'result-size-total': 1234 },
    })
  );
  await expect(page.locator('#resultSize')).toHaveText('1,234');

  const lateUpdate = page.evaluate(
    () =>
      new Promise<void>((resolve) => {
        window.addEventListener('query-result-size', () => setTimeout(resolve), { once: true });
      })
  );
  // NOTE: a round trip, so that the listener above is registered.
  await page.evaluate(() => {});
  sendRuntimeInformation(0);
  await lateUpdate;
  await expect(page.locator('#resultSize')).toHaveText('1,234');

  response.end();
  await expect(page.locator('#resultsTableContainer')).toContainText('a');
  await expect(page.locator('#resultSize')).toHaveText('1,234');
  server.close();
});
