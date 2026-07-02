import { forwardRef, type HTMLAttributes, type ReactNode } from 'react';
import styled, { css } from 'styled-components';

const ThreadSurface = styled.section`
  width: min(960px, calc(100vw - 360px));
  margin: 28px auto 190px;
  color: #3f434b;
  font-size: 14px;
  line-height: 1.65;

  @media (max-width: 920px) {
    width: calc(100vw - 32px);
    margin-top: 22px;
  }
`;

const MessageArticle = styled.article<{
  $role: 'assistant' | 'user';
  $revealing?: boolean;
}>`
  width: ${(props) => (props.$role === 'user' ? 'fit-content' : '90%')};
  max-width: ${(props) =>
    props.$role === 'user' ? 'min(720px, 82%)' : '900px'};
  margin: ${(props) =>
    props.$role === 'user' ? '0 0 20px auto' : '0 auto 34px 0'};
  animation: ${(props) =>
    props.$revealing ? 'goose-like-message-in 0.36s ease-out' : 'none'};

  ${(props) =>
    props.$role === 'user'
      ? css`
          padding: 10px 14px;
          color: #3f434b;
          white-space: pre-wrap;
          background: #f4f6f7;
          border: 1px solid #e3e6ea;
          border-radius: 8px;
          box-shadow: none;
        `
      : css`
          padding: 0;
          background: transparent;
          border: 0;
          box-shadow: none;
        `}

  @keyframes goose-like-message-in {
    from {
      opacity: 0.28;
      transform: translateY(6px);
    }
    to {
      opacity: 1;
      transform: translateY(0);
    }
  }
`;

const AssistantHeader = styled.div`
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 8px;
  min-height: 24px;
  margin-bottom: 8px;
  color: #878787;
  font-size: 12px;
  line-height: 18px;
`;

const AssistantMark = styled.span`
  width: 7px;
  height: 7px;
  background: #91cb80;
  border-radius: 999px;
  box-shadow: 0 0 0 3px rgba(145, 203, 128, 0.16);
`;

const AssistantLabel = styled.strong`
  color: #3f434b;
  font-size: 13px;
  font-weight: 600;
  letter-spacing: 0;
`;

const MessageBody = styled.div<{ $role: 'assistant' | 'user' }>`
  min-width: 0;
  color: #3f434b;
  white-space: ${(props) => (props.$role === 'user' ? 'pre-wrap' : 'normal')};

  p:first-child {
    margin-top: 0;
  }

  p:last-child {
    margin-bottom: 0;
  }
`;

const ComposerDock = styled.div`
  position: fixed;
  bottom: 18px;
  left: calc(50% + 149px);
  z-index: 999;
  width: min(960px, calc(100vw - 360px));
  transform: translateX(-50%);

  @media (max-width: 920px) {
    right: 12px;
    left: 12px;
    width: auto;
    transform: none;
  }
`;

const ComposerStatus = styled.div`
  margin: 0 0 8px;
`;

const EmptyState = styled.div`
  display: flex;
  min-height: min(180px, calc(100vh - 420px));
  align-items: flex-start;
  justify-content: center;
  padding: 56px 16px 16px;
  color: #7a828d;
  text-align: center;
`;

const EmptyStateInner = styled.div`
  display: flex;
  max-width: 420px;
  flex-direction: column;
  align-items: center;
  gap: 8px;
`;

const EmptyStateMark = styled.span`
  width: 8px;
  height: 8px;
  margin-bottom: 4px;
  background: #91cb80;
  border-radius: 999px;
  box-shadow: 0 0 0 4px rgba(145, 203, 128, 0.14);
`;

const EmptyStateTitle = styled.div`
  color: #3f434b;
  font-size: 14px;
  font-weight: 600;
  line-height: 1.45;
`;

const EmptyStateDescription = styled.div`
  color: #878787;
  font-size: 13px;
  line-height: 1.5;
`;

type GooseLikeThreadSurfaceProps = {
  children: ReactNode;
} & HTMLAttributes<HTMLElement>;

export const GooseLikeThreadSurface = forwardRef<
  HTMLElement,
  GooseLikeThreadSurfaceProps
>(function GooseLikeThreadSurface({ children, ...surfaceProps }, ref) {
  return (
    <ThreadSurface {...surfaceProps} ref={ref} data-goose-like-thread="true">
      {children}
    </ThreadSurface>
  );
});

type GooseLikeMessageProps = {
  role: 'assistant' | 'user';
  label?: ReactNode;
  statusChips?: ReactNode;
  revealing?: boolean;
  children: ReactNode;
} & Omit<HTMLAttributes<HTMLElement>, 'role'>;

export function GooseLikeMessage({
  role,
  label = 'Goose',
  statusChips,
  revealing,
  children,
  className,
  ...messageProps
}: GooseLikeMessageProps) {
  const roleClassName =
    role === 'assistant'
      ? 'goose-like-assistant-message'
      : 'goose-like-user-message';

  return (
    <MessageArticle
      {...messageProps}
      className={[className, roleClassName].filter(Boolean).join(' ')}
      data-role={role}
      $role={role}
      $revealing={revealing}
    >
      {role === 'assistant' && (
        <AssistantHeader>
          <AssistantMark aria-hidden="true" />
          <AssistantLabel className="goose-like-assistant-label">
            {label}
          </AssistantLabel>
          {statusChips}
        </AssistantHeader>
      )}
      <MessageBody $role={role}>{children}</MessageBody>
    </MessageArticle>
  );
}

type GooseLikeComposerDockProps = {
  processing?: boolean;
  processingLabel?: ReactNode;
  processingStatus?: ReactNode;
  children: ReactNode;
} & HTMLAttributes<HTMLDivElement>;

export const GooseLikeComposerDock = forwardRef<
  HTMLDivElement,
  GooseLikeComposerDockProps
>(function GooseLikeComposerDock(
  {
    processing = false,
    processingLabel = '正在执行',
    processingStatus,
    children,
    ...dockProps
  },
  ref,
) {
  return (
    <ComposerDock
      {...dockProps}
      ref={ref}
      data-goose-like-composer="true"
      data-processing={processing ? 'true' : 'false'}
    >
      {processing && (
        <ComposerStatus>
          {processingStatus || <span>{processingLabel}</span>}
        </ComposerStatus>
      )}
      {children}
    </ComposerDock>
  );
});

type GooseLikeEmptyStateProps = {
  title?: ReactNode;
  description?: ReactNode;
  children?: ReactNode;
  showMark?: boolean;
} & HTMLAttributes<HTMLDivElement>;

export function GooseLikeEmptyState({
  title,
  description,
  children,
  showMark = true,
  ...emptyProps
}: GooseLikeEmptyStateProps) {
  return (
    <EmptyState {...emptyProps} data-goose-like-empty-state="true">
      <EmptyStateInner>
        {showMark && <EmptyStateMark aria-hidden="true" />}
        {title && <EmptyStateTitle>{title}</EmptyStateTitle>}
        {description && (
          <EmptyStateDescription>{description}</EmptyStateDescription>
        )}
        {children}
      </EmptyStateInner>
    </EmptyState>
  );
}
