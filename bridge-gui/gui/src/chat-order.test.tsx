import { fireEvent, render, screen, waitFor, act } from '@testing-library/react';
import App from './app';
import { MockBridge } from './test/mock-bridge';
import { seedProject } from './test/seed';

function setup() {
  seedProject();
  const mock = new MockBridge();
  mock.rpcImpl['git-status'] = () => ({ repo: false });
  render(<App client={mock} />);
  act(() => { mock.open(); });
  return mock;
}

function send(text: string) {
  fireEvent.change(screen.getByTestId('composer-input'), { target: { value: text } });
  fireEvent.click(screen.getByTestId('send-btn'));
}

/** True when a precedes b in document order (4 = DOCUMENT_POSITION_FOLLOWING). */
function precedes(a: Element, b: Element): boolean {
  return Boolean(a.compareDocumentPosition(b) & 4);
}

test('second send keeps order: old reply, chips, new user msg, working, live run', async () => {
  const mock = setup();
  mock.execImpl = (id) => {
    mock.emitExec(id, { type: 'exec-start' });
    mock.emitExec(id, { type: 'exec-done', text: 'First reply.\n[SUGGEST]\nRun the tests\nReview the diff\nShip it\n[/SUGGEST]', exitCode: 0, terminal: 'completed' });
  };
  send('first question');
  await waitFor(() => expect(screen.getByTestId('suggest-chips')).toBeInTheDocument());

  // Second run stays live so the working animation is on screen.
  mock.execImpl = (id) => {
    mock.emitExec(id, { type: 'exec-start' });
  };
  send('second question');
  await waitFor(() => expect(screen.getByTestId('thinking-block')).toBeInTheDocument());
  await waitFor(() => expect(screen.getByTestId('live-run')).toBeInTheDocument());

  const list = screen.getByTestId('message-list');
  expect(list).toHaveTextContent('second question');
  // Chips from the first reply must not disappear when the second send goes out.
  expect(screen.getByTestId('suggest-chips')).toBeInTheDocument();

  const firstUser = screen.getByText('first question');
  const firstReply = screen.getByText(/First reply\./);
  const chips = screen.getByTestId('suggest-chips');
  const secondUser = screen.getByText('second question');
  const thinking = screen.getByTestId('thinking-block');
  const live = screen.getByTestId('live-run');

  expect(precedes(firstUser, firstReply)).toBe(true);
  expect(precedes(firstReply, chips)).toBe(true);
  expect(precedes(chips, secondUser)).toBe(true);
  expect(precedes(secondUser, thinking)).toBe(true);
  expect(precedes(thinking, live)).toBe(true);
});

test('new output follows only when already at the bottom', async () => {
  const mock = setup();
  mock.execImpl = (id) => {
    mock.emitExec(id, { type: 'exec-start' });
  };
  const list = screen.getByTestId('message-list');
  // jsdom has no layout: fake a tall scrollable list.
  Object.defineProperty(list, 'scrollHeight', { value: 1000, configurable: true });
  Object.defineProperty(list, 'clientHeight', { value: 400, configurable: true });

  // Scrolled up-thread: sending must not move the viewport.
  list.scrollTop = 100;
  send('hello while reading');
  await waitFor(() => expect(screen.getByTestId('thinking-block')).toBeInTheDocument());
  expect(list.scrollTop).toBe(100);

  // Near the bottom: streamed output sticks to the bottom.
  list.scrollTop = 590;
  const id = (mock.sent[0] as Record<string, unknown>)['id'] as string;
  act(() => {
    mock.emitExec(id, { type: 'exec-delta', text: 'streaming...' });
  });
  await waitFor(() => expect(list.scrollTop).toBe(1000));
});
