import { renderToStaticMarkup } from 'react-dom/server';
import {
  GooseLikeComposerDock,
  GooseLikeEmptyState,
  GooseLikeMessage,
  GooseLikeThreadSurface,
} from './GooseLikeThread';

describe('GooseLikeThread', () => {
  test('renders assistant messages as an unframed Goose-like reading flow', () => {
    const markup = renderToStaticMarkup(
      <GooseLikeThreadSurface>
        <GooseLikeMessage
          role="assistant"
          label="深度分析"
          statusChips={<span data-testid="status-chip">完成</span>}
        >
          <p>分析完成</p>
        </GooseLikeMessage>
      </GooseLikeThreadSurface>,
    );

    expect(markup).toContain('data-goose-like-thread="true"');
    expect(markup).toContain('data-role="assistant"');
    expect(markup).toContain('goose-like-assistant-message');
    expect(markup).toContain('深度分析');
    expect(markup).toContain('分析完成');
  });

  test('renders user messages as compact right-aligned bubbles', () => {
    const markup = renderToStaticMarkup(
      <GooseLikeMessage role="user">本月销售额是多少？</GooseLikeMessage>,
    );

    expect(markup).toContain('data-role="user"');
    expect(markup).toContain('goose-like-user-message');
    expect(markup).not.toContain('goose-like-assistant-label');
  });

  test('renders a fixed composer dock with processing status', () => {
    const markup = renderToStaticMarkup(
      <GooseLikeComposerDock processing processingLabel="深度分析正在执行">
        <div data-testid="composer">composer</div>
      </GooseLikeComposerDock>,
    );

    expect(markup).toContain('data-goose-like-composer="true"');
    expect(markup).toContain('data-processing="true"');
    expect(markup).toContain('深度分析正在执行');
    expect(markup).toContain('composer');
  });

  test('renders a quiet Goose-like empty state without Ant Design empty markup', () => {
    const markup = renderToStaticMarkup(
      <GooseLikeEmptyState
        title="开始一个深度分析会话"
        description="选择工具或直接提问"
      />,
    );

    expect(markup).toContain('data-goose-like-empty-state="true"');
    expect(markup).toContain('开始一个深度分析会话');
    expect(markup).toContain('选择工具或直接提问');
    expect(markup).not.toContain('ant-empty');
  });

  test('allows an empty state with only the ready mark', () => {
    const markup = renderToStaticMarkup(
      <GooseLikeEmptyState aria-label="深度分析就绪" />,
    );

    expect(markup).toContain('data-goose-like-empty-state="true"');
    expect(markup).toContain('aria-label="深度分析就绪"');
    expect(markup).not.toContain('开始一个深度分析会话');
  });

  test('can hide the ready mark for a blank workbench empty state', () => {
    const markup = renderToStaticMarkup(
      <GooseLikeEmptyState aria-label="深度分析就绪" showMark={false} />,
    );

    expect(markup).toContain('data-goose-like-empty-state="true"');
    expect(markup).toContain('aria-label="深度分析就绪"');
    expect(markup).not.toContain('aria-hidden="true"');
  });
});
