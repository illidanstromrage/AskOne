import { useEffect, useRef, useState } from 'react';
import styled from 'styled-components';
import { Button, Typography } from 'antd';
import CheckOutlined from '@ant-design/icons/CheckOutlined';
import CopyOutlined from '@ant-design/icons/CopyOutlined';
import { Loading } from '@/components/PageLoading';

export interface BaseProps {
  code: string;
  copyable?: boolean;
  inline?: boolean;
  loading?: boolean;
  maxHeight?: string;
  showLineNumbers?: boolean;
  backgroundColor?: string;
  onCopy?: () => void;
}

export type CodeToken = {
  type: string;
  value: string;
};

export type LineTokenizer = (line: string) => CodeToken[];

export const plainTextTokenizer: LineTokenizer = (line) => [
  { type: 'text', value: line },
];

const CODE_THEME_CSS = `
.askone-code-theme .ace_keyword { color: #8959a8; font-weight: 700; }
.askone-code-theme .ace_string { color: #718c00; }
.askone-code-theme .ace_constant,
.askone-code-theme .ace_numeric { color: #f5871f; }
.askone-code-theme .ace_comment { color: #8e908c; font-style: italic; }
.askone-code-theme .ace_variable,
.askone-code-theme .ace_property { color: #4271ae; }
.askone-code-theme .ace_punctuation,
.askone-code-theme .ace_operator { color: #3e4147; }
`;

const getBlockStyles = (props: {
  inline?: boolean;
  backgroundColor?: string;
}) => {
  if (props.inline) {
    return `
      display: inline;
      border: none;
      background: transparent !important;
      padding: 0;
      * { display: inline !important; }
    `;
  }
  return `
    background: ${props.backgroundColor || 'var(--gray-1)'} !important;
    padding: 8px;
  `;
};

export const Block = styled.div<{
  maxHeight?: string;
  inline?: boolean;
  backgroundColor?: string;
}>`
  position: relative;
  white-space: pre;
  font-size: 13px;
  border: 1px var(--gray-4) solid;
  border-radius: 4px;
  font-family: 'Source Code Pro', monospace;
  user-select: text;
  cursor: text;
  &:focus {
    outline: none;
  }
  ${getBlockStyles}

  .adm-code-wrap {
    ${(props) => (props.inline ? '' : 'overflow: auto;')}
    ${(props) => (props.maxHeight ? `max-height: ${props.maxHeight}px;` : ``)}
    user-select: text;
  }

  .adm-code-line {
    display: block;
    user-select: text;
    &-number {
      user-select: none;
      display: inline-block;
      min-width: 14px;
      text-align: right;
      margin-right: 1em;
      color: var(--gray-6);
      font-weight: 700;
      font-size: 12px;
    }
  }
`;

export const CopyText = styled(Typography.Text)<{ $hasVScrollbar: boolean }>`
  position: absolute;
  top: 0;
  right: ${(props) => (props.$hasVScrollbar ? '20px' : '0')};
  font-size: 0;
  button {
    background: var(--gray-1) !important;
  }

  .ant-typography-copy {
    font-size: 12px;
  }

  .ant-btn:not(:hover) {
    color: var(--gray-8);
  }
`;

export const addThemeStyleManually = (cssText: string) => {
  const id = 'askone-code-theme';
  const themeElement = document.getElementById(id);
  if (!themeElement) {
    const styleElement = document.createElement('style');
    styleElement.id = id;
    document.head.appendChild(styleElement);
    styleElement.appendChild(document.createTextNode(cssText));
  }
};

export const createCodeBlock = (
  tokenizeLine: LineTokenizer = plainTextTokenizer,
) => {
  return function CodeBlock(props: BaseProps) {
    const {
      code,
      copyable,
      maxHeight,
      inline,
      loading,
      showLineNumbers,
      backgroundColor,
      onCopy,
    } = props;

    const codeWrapRef = useRef<HTMLDivElement>(null);
    const [hasVerticalScrollbar, setHasVerticalScrollbar] =
      useState<boolean>(false);

    useEffect(() => {
      addThemeStyleManually(CODE_THEME_CSS);
    }, []);

    useEffect(() => {
      const el = codeWrapRef.current;
      if (!el) return;

      const hasScroll = el.scrollHeight > el.clientHeight;
      setHasVerticalScrollbar(hasScroll);
    }, [code]);

    const lines = (code || '').split('\n').map((line, index) => {
      const tokens = tokenizeLine(line);
      const children = tokens.map((token, tokenIndex) => {
        const classNames = token.type.split('.').map((name) => `ace_${name}`);
        return (
          <span key={tokenIndex} className={classNames.join(' ')}>
            {token.value}
          </span>
        );
      });

      return (
        <span className="adm-code-line ace_line" key={`${line}-${index}`}>
          {showLineNumbers && (
            <span className="adm-code-line-number">{index + 1}</span>
          )}
          {children}
        </span>
      );
    });

    const handleKeyDown = (e: React.KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key === 'a') {
        e.preventDefault();
        const selection = window.getSelection();
        const range = document.createRange();
        range.selectNodeContents(
          e.currentTarget.querySelector('.adm-code-wrap') || e.currentTarget,
        );
        selection?.removeAllRanges();
        selection?.addRange(range);
      }
    };

    return (
      <Block
        className="ace_editor ace-tomorrow askone-code-theme adm_code-block"
        maxHeight={maxHeight}
        inline={inline}
        backgroundColor={backgroundColor}
        tabIndex={0}
        onKeyDown={handleKeyDown}
      >
        <Loading spinning={loading}>
          <div className="adm-code-wrap" ref={codeWrapRef}>
            {lines}
            {copyable && (
              <CopyText
                $hasVScrollbar={hasVerticalScrollbar}
                copyable={{
                  onCopy,
                  icon: [
                    <Button
                      key="copy-icon"
                      icon={<CopyOutlined />}
                      size="small"
                      style={{ backgroundColor: 'transparent' }}
                    />,
                    <Button
                      key="copied-icon"
                      icon={<CheckOutlined className="green-6" />}
                      size="small"
                    />,
                  ],
                  text: code,
                }}
              >
                {code}
              </CopyText>
            )}
          </div>
        </Loading>
      </Block>
    );
  };
};
