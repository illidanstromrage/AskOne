import { useEffect, useRef, useState } from 'react';
import { Input, Button, Dropdown, Tooltip, message } from 'antd';
import ApiOutlined from '@ant-design/icons/ApiOutlined';
import BarChartOutlined from '@ant-design/icons/BarChartOutlined';
import CloseOutlined from '@ant-design/icons/CloseOutlined';
import ExperimentOutlined from '@ant-design/icons/ExperimentOutlined';
import FileExcelOutlined from '@ant-design/icons/FileExcelOutlined';
import FilePdfOutlined from '@ant-design/icons/FilePdfOutlined';
import FilePptOutlined from '@ant-design/icons/FilePptOutlined';
import FileSearchOutlined from '@ant-design/icons/FileSearchOutlined';
import FileTextOutlined from '@ant-design/icons/FileTextOutlined';
import FileWordOutlined from '@ant-design/icons/FileWordOutlined';
import PaperClipOutlined from '@ant-design/icons/PaperClipOutlined';
import PlusOutlined from '@ant-design/icons/PlusOutlined';
import RightOutlined from '@ant-design/icons/RightOutlined';
import SendOutlined from '@ant-design/icons/SendOutlined';
import StopOutlined from '@ant-design/icons/StopOutlined';
import TableOutlined from '@ant-design/icons/TableOutlined';
import styled, { css } from 'styled-components';
import { attachLoading } from '@/utils/helper';
import {
  ASK_PLUS_CAPABILITY_ACTIONS,
  ASK_PLUS_CAPABILITY_GROUPS,
  ASK_PLUS_UPLOAD_ACTIONS,
  CapabilityAction,
  UploadCapabilityMode,
  appendCapabilityPrompt,
  defaultCapabilityGroupId,
} from './CapabilityMenuModel';

const ASK_PLUS_MAX_ATTACHMENTS = 5;
const ASK_PLUS_MAX_ATTACHMENT_BYTES = 8 * 1024 * 1024;
export const ASK_PLUS_ATTACHMENT_ACCEPT =
  '.pdf,.doc,.docx,.ppt,.pptx,.xls,.xlsx,.xlsm,.csv,.tsv,.txt,.md,.markdown,.json,.xml,.yaml,.yml,.sql,.log,.png,.jpg,.jpeg,.gif,.webp';

const ASK_PLUS_ATTACHMENT_EXTENSIONS = new Set(
  ASK_PLUS_ATTACHMENT_ACCEPT.split(',')
    .map((item) => item.trim().toLowerCase())
    .filter(Boolean),
);

const ACCEPTED_EXTENSION_BY_MIME: Record<string, string> = {
  'application/json': '.json',
  'application/msword': '.doc',
  'application/pdf': '.pdf',
  'application/vnd.ms-excel': '.xls',
  'application/vnd.ms-excel.sheet.macroenabled.12': '.xlsm',
  'application/vnd.ms-powerpoint': '.ppt',
  'application/vnd.openxmlformats-officedocument.presentationml.presentation':
    '.pptx',
  'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet': '.xlsx',
  'application/vnd.openxmlformats-officedocument.wordprocessingml.document':
    '.docx',
  'application/xml': '.xml',
  'application/x-ndjson': '.json',
  'image/gif': '.gif',
  'image/jpeg': '.jpg',
  'image/png': '.png',
  'image/webp': '.webp',
  'text/csv': '.csv',
  'text/markdown': '.md',
  'text/plain': '.txt',
  'text/tab-separated-values': '.tsv',
  'text/xml': '.xml',
  'text/yaml': '.yaml',
};

const getFileExtension = (filename = '') =>
  filename.toLowerCase().match(/(\.[^.]+)$/)?.[1] || '';

const getAcceptedExtensionForFile = (file: {
  name?: string;
  type?: string;
}) => {
  const extension = getFileExtension(file.name || '');
  if (extension && ASK_PLUS_ATTACHMENT_EXTENSIONS.has(extension)) {
    return extension;
  }
  const mimeExtension =
    ACCEPTED_EXTENSION_BY_MIME[String(file.type || '').toLowerCase()] || '';
  return ASK_PLUS_ATTACHMENT_EXTENSIONS.has(mimeExtension) ? mimeExtension : '';
};

export const isAskPlusAttachmentAccepted = (file: {
  name?: string;
  type?: string;
}) => {
  return Boolean(getAcceptedExtensionForFile(file));
};

export const inferAttachmentFilename = (
  file: { name?: string; type?: string },
  index = 0,
) => {
  const name = String(file.name || '').trim();
  if (name) return name;
  const extension = getAcceptedExtensionForFile(file) || '.bin';
  const prefix = String(file.type || '')
    .toLowerCase()
    .startsWith('image/')
    ? 'pasted-image'
    : 'pasted-file';
  return `${prefix}-${index + 1}${extension}`;
};

export const formatAttachmentSize = (size: number) => {
  const bytes = Number(size || 0);
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) {
    const value = bytes / 1024;
    return `${Number.isInteger(value) ? value : value.toFixed(1)} KB`;
  }
  const value = bytes / (1024 * 1024);
  return `${Number.isInteger(value) ? value : value.toFixed(1)} MB`;
};

export type AttachmentVisualKind =
  | 'excel'
  | 'ppt'
  | 'word'
  | 'pdf'
  | 'image'
  | 'text'
  | 'file';

export const getAttachmentVisualKind = (
  filename = '',
): AttachmentVisualKind => {
  const lowerName = filename.toLowerCase();
  if (/\.(xls|xlsx|xlsm|csv|tsv)$/i.test(lowerName)) return 'excel';
  if (/\.(ppt|pptx)$/i.test(lowerName)) return 'ppt';
  if (/\.(doc|docx)$/i.test(lowerName)) return 'word';
  if (/\.pdf$/i.test(lowerName)) return 'pdf';
  if (/\.(png|jpe?g|gif|webp)$/i.test(lowerName)) return 'image';
  if (/\.(txt|md|markdown|json|xml|yaml|yml|sql|log)$/i.test(lowerName))
    return 'text';
  return 'file';
};

export const getAttachmentFingerprint = (file: {
  filename?: string;
  name?: string;
  size?: number;
  lastModified?: number;
}) =>
  [
    String(file.filename || file.name || '')
      .trim()
      .toLowerCase(),
    Number(file.size || 0),
    Number(file.lastModified || 0),
  ].join(':');

export type PromptInputVariant = 'default' | 'goose';

const PromptShell = styled.div<{
  $variant?: PromptInputVariant;
  $dragging?: boolean;
}>`
  position: relative;
  display: flex;
  align-items: center;
  gap: 10px;
  width: 100%;
  min-height: 60px;
  padding: 8px 10px;
  background: linear-gradient(
    180deg,
    rgba(255, 255, 255, 0.99) 0%,
    rgba(248, 252, 255, 0.98) 100%
  );
  border: 1px solid rgba(21, 93, 252, 0.16);
  border-radius: 14px;
  box-shadow: none;
  transition:
    border-color 0.16s ease,
    box-shadow 0.16s ease,
    background 0.16s ease;

  ${(props) =>
    props.$variant === 'goose' &&
    css`
      min-height: 58px;
      padding: 6px 7px;
      background: #ffffff;
      border-color: #dfe3e8;
      border-radius: 8px;
      box-shadow: none;
    `}

  ${(props) =>
    props.$dragging &&
    css`
      background: ${props.$variant === 'goose' ? '#fffdfd' : '#f8fbff'};
      border-color: ${props.$variant === 'goose'
        ? 'rgba(192, 53, 74, 0.42)'
        : 'rgba(21, 93, 252, 0.56)'};
      box-shadow:
        0 0 0 2px
          ${props.$variant === 'goose'
            ? 'rgba(192, 53, 74, 0.08)'
            : 'rgba(21, 93, 252, 0.12)'},
        ${props.$variant === 'goose'
          ? '0 0 0 rgba(0, 0, 0, 0)'
          : '0 16px 38px rgba(15, 23, 42, 0.12)'};
    `}

  @media (max-width: 720px) {
    align-items: flex-end;
    gap: 8px;
    padding: 8px;
  }
`;

const InputColumn = styled.div`
  flex: 1;
  min-width: 0;
`;

const AttachmentRow = styled.div`
  display: flex;
  flex-wrap: wrap;
  gap: 6px;
  margin: 0 0 8px;
  min-width: 0;
`;

const AttachmentChip = styled.div<{ $variant?: PromptInputVariant }>`
  display: inline-flex;
  align-items: center;
  gap: 8px;
  max-width: min(100%, 340px);
  min-width: 0;
  min-height: 32px;
  padding: 4px 6px 4px 5px;
  color: #22252a;
  background: #f8fbff;
  border: 1px solid #d7e5ff;
  border-radius: 8px;
  font-size: 12px;
  line-height: 1.2;

  ${(props) =>
    props.$variant === 'goose' &&
    css`
      gap: 7px;
      min-height: 30px;
      background: #f8fbff;
      border-color: #d7e5ff;
    `}

  &:hover {
    border-color: #b9d3ff;
  }
`;

const AttachmentIconSlot = styled.span`
  display: inline-flex;
  align-items: center;
  justify-content: center;
  width: 24px;
  height: 24px;
  flex: 0 0 24px;
  color: #155dfc;
  background: #edf4ff;
  border-radius: 6px;

  .anticon {
    color: currentColor;
    font-size: 14px;
  }
`;

const AttachmentChipText = styled.span`
  display: flex;
  flex-direction: column;
  min-width: 0;
`;

const AttachmentChipName = styled.span`
  max-width: 220px;
  overflow: hidden;
  color: #22252a;
  font-weight: 600;
  text-overflow: ellipsis;
  white-space: nowrap;
`;

const AttachmentChipMeta = styled.span`
  color: #7a828d;
  font-size: 11px;
`;

const AttachmentRemoveButton = styled.button`
  display: inline-flex;
  align-items: center;
  justify-content: center;
  width: 20px;
  height: 20px;
  padding: 0;
  color: #59616c;
  background: transparent;
  border: 0;
  border-radius: 6px;
  cursor: pointer;

  .anticon {
    color: currentColor;
    font-size: 11px;
  }

  &:hover,
  &:focus {
    color: #22252a;
    background: #e3e6ea;
    outline: none;
  }

  &:disabled {
    cursor: not-allowed;
    opacity: 0.44;
  }
`;

const AttachmentDropHint = styled.div<{ $visible: boolean }>`
  pointer-events: none;
  position: absolute;
  inset: 4px;
  z-index: 2;
  display: ${(props) => (props.$visible ? 'flex' : 'none')};
  align-items: center;
  justify-content: center;
  color: #3f434b;
  background: rgba(255, 255, 255, 0.94);
  border: 1px dashed rgba(63, 67, 75, 0.34);
  border-radius: 8px;
  font-size: 13px;
  font-weight: 650;
`;

const StyledTextArea = styled(Input.TextArea)`
  width: 100%;
  padding: 8px 2px !important;
  border: 0 !important;
  color: #111827;
  background: transparent !important;
  box-shadow: none !important;
  font-size: 14px;
  line-height: 1.55;

  transition:
    border-color 0.2s ease,
    box-shadow 0.2s ease;

  &:focus,
  &.ant-input-focused {
    box-shadow: none !important;
  }
`;

const PromptButton = styled(Button)<{ $variant?: PromptInputVariant }>`
  width: 44px;
  min-width: 44px;
  height: 44px;
  border-radius: 14px;
  color: #155dfc !important;
  background: linear-gradient(
    135deg,
    #ffffff 0%,
    #eef6ff 46%,
    #dbeafe 100%
  ) !important;
  border: 1px solid rgba(21, 93, 252, 0.24) !important;
  box-shadow:
    0 12px 28px rgba(21, 93, 252, 0.16),
    inset 0 1px 0 rgba(255, 255, 255, 0.94);

  .anticon {
    color: #155dfc;
    font-size: 19px;
    transform: translateX(1px);
  }

  &:hover,
  &:focus {
    color: #fff !important;
    background: linear-gradient(
      135deg,
      #2f7bff 0%,
      #155dfc 52%,
      #0f62fe 100%
    ) !important;
    border-color: rgba(21, 93, 252, 0.42) !important;
    box-shadow:
      0 16px 34px rgba(21, 93, 252, 0.25),
      0 4px 10px rgba(15, 93, 252, 0.16);
    transform: translateY(-1px);

    .anticon {
      color: #fff;
    }
  }

  &[disabled],
  &[disabled]:hover {
    color: #b3bfd1 !important;
    background: #f1f5f9 !important;
    border-color: #dbe4ef !important;
    box-shadow: none;
    transform: none;

    .anticon {
      color: #b3bfd1;
    }
  }

  ${(props) =>
    props.$variant === 'goose' &&
    css`
      width: 40px;
      min-width: 40px;
      height: 40px;
      color: #ffffff !important;
      background: var(--askone-accent) !important;
      border-color: var(--askone-accent) !important;
      border-radius: 8px;
      box-shadow: none;
      transform: none;

      .anticon {
        color: #ffffff;
        font-size: 17px;
      }

      &:hover,
      &:focus {
        color: #ffffff !important;
        background: #0f62fe !important;
        border-color: #0f62fe !important;
        box-shadow: 0 6px 14px rgba(21, 93, 252, 0.16);
        transform: none;
      }

      &[disabled],
      &[disabled]:hover {
        color: #cbd1d6 !important;
        background: #f4f6f7 !important;
        border-color: #e3e6ea !important;
        box-shadow: none;
        transform: none;

        .anticon {
          color: #cbd1d6;
        }
      }
    `}

  @media (max-width: 720px) {
    min-width: 44px;
    margin-left: 0 !important;
  }
`;

const StopButton = styled(Button)`
  width: 42px;
  min-width: 42px;
  height: 42px;
  border-radius: 50%;
  color: #d14343 !important;
  background: #fff8f8 !important;
  border-color: rgba(209, 67, 67, 0.2) !important;
  box-shadow: 0 10px 22px rgba(209, 67, 67, 0.08);

  .anticon {
    color: #d14343;
    font-size: 18px;
  }

  &:hover,
  &:focus {
    color: #b42318 !important;
    background: #fff1f1 !important;
    border-color: rgba(180, 35, 24, 0.32) !important;
    box-shadow: 0 12px 26px rgba(209, 67, 67, 0.12);

    .anticon {
      color: #b42318;
    }
  }

  @media (max-width: 720px) {
    min-width: 42px;
    margin-left: 0 !important;
  }
`;

const ToolActions = styled.div<{ $variant?: PromptInputVariant }>`
  display: flex;
  gap: 6px;

  .ant-btn {
    width: 42px;
    height: 42px;
    color: #111827;
    background: #fff;
    border-color: rgba(15, 23, 42, 0.12);
    border-radius: 8px;
    box-shadow: none;
  }

  .ant-btn:hover,
  .ant-btn:focus {
    color: #111827;
    background: var(--askone-teal-soft);
    border-color: rgba(15, 118, 110, 0.2);
  }

  ${(props) =>
    props.$variant === 'goose' &&
    css`
      .ant-btn {
        width: 40px;
        height: 40px;
        color: #155dfc;
        background: #f8fbff;
        border-color: #d7e5ff;
        border-radius: 8px;
      }

      .ant-btn:hover,
      .ant-btn:focus {
        color: #0f62fe;
        background: #edf4ff;
        border-color: #b9d3ff;
      }
    `}

  @media (max-width: 720px) {
    margin-right: 0;
  }
`;

const CapabilityMenuLabel = styled.span`
  display: flex;
  flex-direction: column;
  min-width: 0;
  line-height: 1.2;
`;

const CapabilityDescription = styled.span`
  color: var(--gray-6);
  font-size: 11px;
`;

const CapabilityDropdownPanel = styled.div`
  display: grid;
  grid-template-columns: 164px minmax(220px, 1fr);
  width: min(520px, calc(100vw - 32px));
  min-height: 244px;
  padding: 8px;
  background: #fff;
  border: 1px solid #e3e6ea;
  border-radius: 8px;
  box-shadow: 0 18px 48px rgba(15, 23, 42, 0.14);

  @media (max-width: 560px) {
    grid-template-columns: 138px minmax(0, 1fr);
    width: calc(100vw - 24px);
  }
`;

const CapabilityGroupList = styled.div`
  display: flex;
  flex-direction: column;
  gap: 4px;
  padding: 4px;
  border-right: 1px solid rgba(15, 23, 42, 0.08);
`;

const CapabilityGroupButton = styled.button<{ $active: boolean }>`
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  width: 100%;
  height: 38px;
  padding: 0 10px;
  color: ${(props) =>
    props.$active ? 'var(--askone-accent)' : 'var(--askone-text-secondary)'};
  background: ${(props) =>
    props.$active ? 'var(--askone-accent-soft)' : 'transparent'};
  border: 0;
  border-radius: 8px;
  cursor: pointer;
  font-size: 13px;
  font-weight: 650;
  line-height: 20px;
  text-align: left;

  &:hover,
  &:focus {
    color: var(--askone-accent);
    background: var(--askone-accent-soft);
    outline: none;
  }

  .anticon {
    color: currentColor;
    font-size: 10px;
  }
`;

const CapabilityGroupName = styled.span`
  min-width: 0;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
`;

const CapabilityItems = styled.div`
  display: flex;
  flex-direction: column;
  gap: 4px;
  padding: 4px 4px 4px 8px;
`;

const CapabilityItemButton = styled.button`
  display: flex;
  align-items: center;
  gap: 10px;
  width: 100%;
  min-height: 46px;
  padding: 8px 10px;
  color: var(--askone-text-primary);
  background: transparent;
  border: 0;
  border-radius: 8px;
  cursor: pointer;
  line-height: 1.2;
  text-align: left;

  .anticon {
    color: #475569;
    font-size: 16px;
  }

  &:hover,
  &:focus {
    background: var(--askone-teal-soft);
    outline: none;
  }

  &:disabled {
    color: var(--gray-6);
    cursor: not-allowed;
    opacity: 0.58;
  }
`;

const HiddenFileInput = styled.input`
  display: none;
`;

interface Props {
  question: string;
  isProcessing: boolean;
  onAsk: (value: string, attachments?: AttachmentPayload[]) => Promise<void>;
  inputProps: {
    placeholder?: string;
  };
  enableAttachments?: boolean;
  enableMcpPlaceholder?: boolean;
  enableCapabilityMenu?: boolean;
  onSelectCapability?: (action: CapabilityAction) => void;
  showStop?: boolean;
  onStop?: () => void;
  draftKey?: string;
  variant?: PromptInputVariant;
}

export type AttachmentPayload = {
  id: string;
  filename: string;
  mimeType: string;
  size: number;
  contentBase64: string;
  lastModified?: number;
  processingMode?: AttachmentProcessingMode;
};

export type AttachmentProcessingMode = UploadCapabilityMode;

const uploadModeMeta = ASK_PLUS_UPLOAD_ACTIONS;

const fileToAttachment = (
  file: File,
  processingMode: AttachmentProcessingMode,
  index: number,
): Promise<AttachmentPayload> =>
  new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onerror = () => reject(reader.error);
    reader.onload = () => {
      const dataUrl = String(reader.result || '');
      resolve({
        id: `${Date.now().toString(36)}-${Math.random()
          .toString(36)
          .slice(2, 8)}`,
        filename: inferAttachmentFilename(file, index),
        mimeType: file.type || 'application/octet-stream',
        size: file.size,
        lastModified: file.lastModified || undefined,
        contentBase64: dataUrl.split(',')[1] || '',
        processingMode,
      });
    };
    reader.readAsDataURL(file);
  });

export default function PromptInput(props: Props) {
  const {
    onAsk,
    isProcessing,
    question,
    inputProps,
    enableAttachments,
    enableMcpPlaceholder,
    enableCapabilityMenu,
    onSelectCapability,
    showStop,
    onStop,
    draftKey,
    variant = 'default',
  } = props;
  const textAreaProps = inputProps || {};
  const $promptInput = useRef<HTMLTextAreaElement>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const uploadModeRef = useRef<AttachmentProcessingMode>('goose');
  const [inputValue, setInputValue] = useState('');
  const [innerLoading, setInnerLoading] = useState(false);
  const [attachments, setAttachments] = useState<AttachmentPayload[]>([]);
  const [dragDepth, setDragDepth] = useState(0);
  const [capabilityMenuOpen, setCapabilityMenuOpen] = useState(false);
  const [activeCapabilityGroupId, setActiveCapabilityGroupId] =
    useState<string>(defaultCapabilityGroupId);

  useEffect(() => {
    if (question) setInputValue(question);
  }, [question]);

  useEffect(() => {
    if (!draftKey || typeof window === 'undefined') return;
    const draft = window.sessionStorage.getItem(draftKey);
    if (draft) setInputValue(draft);
  }, [draftKey]);

  useEffect(() => {
    if (!draftKey || typeof window === 'undefined' || isProcessing) return;
    const value = inputValue.trim();
    if (value) window.sessionStorage.setItem(draftKey, inputValue);
    else window.sessionStorage.removeItem(draftKey);
  }, [draftKey, inputValue, isProcessing]);

  useEffect(() => {
    if (!isProcessing) {
      $promptInput.current?.focus();
      if (!draftKey) setInputValue('');
      setAttachments([]);
    }
  }, [draftKey, isProcessing]);

  const syncInputValue = (event) => {
    setInputValue(event.target.value);
  };

  const isDisabled = innerLoading || isProcessing;
  const canAttach = Boolean(enableAttachments && !isDisabled);
  const isDraggingFiles = canAttach && dragDepth > 0;
  const capabilityBoundary =
    enableAttachments || enableCapabilityMenu || enableMcpPlaceholder
      ? 'ask-plus'
      : 'ask-lite';

  useEffect(() => {
    if (!canAttach && dragDepth) setDragDepth(0);
  }, [canAttach, dragDepth]);

  const handleAsk = async () => {
    if (isDisabled) return;
    const trimmedValue = inputValue.trim();
    if (!trimmedValue && !attachments.length) return;
    const submittedValue = inputValue;
    const submittedAttachments = attachments;
    setInputValue('');
    setAttachments([]);
    if (draftKey && typeof window !== 'undefined') {
      window.sessionStorage.removeItem(draftKey);
    }
    const startAsking = attachLoading(onAsk, setInnerLoading);
    try {
      await startAsking(
        trimmedValue || '请分析我上传的附件',
        submittedAttachments,
      );
    } catch (error) {
      setInputValue(submittedValue);
      setAttachments(submittedAttachments);
      throw error;
    }
  };

  const inputEnter = (event: React.KeyboardEvent<HTMLTextAreaElement>) => {
    if (event.shiftKey) return;
    event.preventDefault();
    handleAsk();
  };

  const handleFiles = async (
    files: FileList | File[],
    mode: AttachmentProcessingMode = uploadModeRef.current,
  ) => {
    const selectedFiles = Array.from(files);
    if (!selectedFiles.length || isDisabled) return;
    const existingFingerprints = new Set(
      attachments.map(getAttachmentFingerprint),
    );
    const seenFingerprints = new Set<string>();
    const acceptedFiles = selectedFiles.filter((file, index) => {
      if (!isAskPlusAttachmentAccepted(file)) return false;
      const fingerprint = getAttachmentFingerprint({
        filename: inferAttachmentFilename(file, index),
        size: file.size,
        lastModified: file.lastModified,
      });
      if (
        existingFingerprints.has(fingerprint) ||
        seenFingerprints.has(fingerprint)
      ) {
        return false;
      }
      seenFingerprints.add(fingerprint);
      return true;
    });
    const rejectedCount = selectedFiles.length - acceptedFiles.length;
    if (rejectedCount) {
      message.warning(`${rejectedCount} 个附件未添加，可能格式不支持或已重复`);
    }
    if (!acceptedFiles.length) return;
    if (attachments.length + acceptedFiles.length > ASK_PLUS_MAX_ATTACHMENTS) {
      message.warning(`一次最多上传 ${ASK_PLUS_MAX_ATTACHMENTS} 个附件`);
      return;
    }
    const nextAttachments: AttachmentPayload[] = [];
    for (const [index, file] of acceptedFiles.entries()) {
      if (file.size > ASK_PLUS_MAX_ATTACHMENT_BYTES) {
        message.warning('单个附件不能超过 8MB');
        continue;
      }
      nextAttachments.push(await fileToAttachment(file, mode, index));
    }
    if (nextAttachments.length) {
      setAttachments((previous) => [...previous, ...nextAttachments]);
      message.success(
        `已添加 ${nextAttachments.length} 个${uploadModeMeta[mode].label}附件`,
      );
    }
  };

  const openFilePicker = (mode: AttachmentProcessingMode = 'goose') => {
    if (isDisabled || uploadModeMeta[mode].disabled) return;
    setCapabilityMenuOpen(false);
    uploadModeRef.current = mode;
    fileInputRef.current?.click();
  };

  const onFileInputChange = async (
    event: React.ChangeEvent<HTMLInputElement>,
  ) => {
    if (event.target.files) {
      await handleFiles(event.target.files, uploadModeRef.current);
    }
    event.target.value = '';
  };

  const hasFilesInDragEvent = (event: React.DragEvent<HTMLElement>) =>
    Array.from(event.dataTransfer?.types || []).includes('Files');

  const handleDragEnter = (event: React.DragEvent<HTMLDivElement>) => {
    if (!canAttach || !hasFilesInDragEvent(event)) return;
    event.preventDefault();
    event.stopPropagation();
    setDragDepth((depth) => depth + 1);
  };

  const handleDragOver = (event: React.DragEvent<HTMLDivElement>) => {
    if (!canAttach || !hasFilesInDragEvent(event)) return;
    event.preventDefault();
    event.stopPropagation();
    event.dataTransfer.dropEffect = 'copy';
  };

  const handleDragLeave = (event: React.DragEvent<HTMLDivElement>) => {
    if (!canAttach || !hasFilesInDragEvent(event)) return;
    event.preventDefault();
    event.stopPropagation();
    setDragDepth((depth) => Math.max(0, depth - 1));
  };

  const handleDrop = (event: React.DragEvent<HTMLDivElement>) => {
    if (!canAttach || !hasFilesInDragEvent(event)) return;
    event.preventDefault();
    event.stopPropagation();
    setDragDepth(0);
    if (event.dataTransfer.files?.length) {
      void handleFiles(event.dataTransfer.files, 'goose');
    }
  };

  const handlePaste = (event: React.ClipboardEvent<HTMLTextAreaElement>) => {
    if (!canAttach || !event.clipboardData.files?.length) return;
    event.preventDefault();
    void handleFiles(event.clipboardData.files, 'goose');
  };

  const selectCapability = (action: CapabilityAction) => {
    if (action.disabled) return;
    setCapabilityMenuOpen(false);
    onSelectCapability?.(action);
    setInputValue((current) => appendCapabilityPrompt(current, action));
    window.setTimeout(() => $promptInput.current?.focus(), 0);
  };

  const keepCapabilityMenuOpen = (event: React.MouseEvent<HTMLElement>) => {
    event.preventDefault();
    event.stopPropagation();
    (event.nativeEvent as any).stopImmediatePropagation?.();
  };

  const iconByCapabilityKind = {
    ppt: <FilePptOutlined />,
    excel: <FileExcelOutlined />,
    word: <FileWordOutlined />,
    chart: <BarChartOutlined />,
    python: <ExperimentOutlined />,
    mcp: <ApiOutlined />,
  };

  const iconByAttachmentKind: Record<AttachmentVisualKind, JSX.Element> = {
    excel: <FileExcelOutlined />,
    ppt: <FilePptOutlined />,
    word: <FileWordOutlined />,
    pdf: <FilePdfOutlined />,
    image: <FileSearchOutlined />,
    text: <FileTextOutlined />,
    file: <PaperClipOutlined />,
  };

  const capabilityActionsById = new Map(
    ASK_PLUS_CAPABILITY_ACTIONS.map((action) => [action.id, action]),
  );

  const renderCapabilityAction = (actionId: string) => {
    if (actionId === 'upload-docling' || actionId === 'upload-goose') {
      if (!enableAttachments) return null;
      const mode: AttachmentProcessingMode =
        actionId === 'upload-goose' ? 'goose' : 'docling';
      return (
        <CapabilityItemButton
          key={actionId}
          type="button"
          disabled={isDisabled || uploadModeMeta[mode].disabled}
          onClick={() => openFilePicker(mode)}
        >
          {mode === 'goose' ? <TableOutlined /> : <FileSearchOutlined />}
          <CapabilityMenuLabel>
            <span>{uploadModeMeta[mode].label}</span>
            <CapabilityDescription>
              {uploadModeMeta[mode].description}
            </CapabilityDescription>
          </CapabilityMenuLabel>
        </CapabilityItemButton>
      );
    }
    const action = capabilityActionsById.get(actionId);
    if (!action) return null;
    return (
      <CapabilityItemButton
        key={action.id}
        type="button"
        disabled={isDisabled || action.disabled}
        onClick={() => selectCapability(action)}
      >
        {iconByCapabilityKind[action.kind]}
        <CapabilityMenuLabel>
          <span>{action.label}</span>
          <CapabilityDescription>{action.description}</CapabilityDescription>
        </CapabilityMenuLabel>
      </CapabilityItemButton>
    );
  };

  const capabilityGroups = ASK_PLUS_CAPABILITY_GROUPS.map((group) => ({
    group,
    items: group.actionIds.map(renderCapabilityAction).filter(Boolean),
  })).filter((group) => group.items.length);
  const activeCapabilityGroup =
    capabilityGroups.find(
      (item) => item.group.id === activeCapabilityGroupId,
    ) ||
    capabilityGroups.find(
      (item) => item.group.id === defaultCapabilityGroupId,
    ) ||
    capabilityGroups[0];

  const capabilityMenu = (
    <CapabilityDropdownPanel
      onMouseDown={keepCapabilityMenuOpen}
      onClick={(event) => event.stopPropagation()}
    >
      <CapabilityGroupList>
        {capabilityGroups.map(({ group }) => {
          const isActive = group.id === activeCapabilityGroup?.group.id;
          return (
            <CapabilityGroupButton
              key={group.id}
              type="button"
              $active={isActive}
              onMouseDown={keepCapabilityMenuOpen}
              onClick={(event) => {
                keepCapabilityMenuOpen(event);
                setActiveCapabilityGroupId(group.id);
                setCapabilityMenuOpen(true);
              }}
            >
              <CapabilityGroupName>{group.label}</CapabilityGroupName>
              <RightOutlined />
            </CapabilityGroupButton>
          );
        })}
      </CapabilityGroupList>
      <CapabilityItems>{activeCapabilityGroup?.items}</CapabilityItems>
    </CapabilityDropdownPanel>
  );

  return (
    <PromptShell
      data-askone-prompt-variant={variant}
      data-askone-capability-boundary={capabilityBoundary}
      data-askone-attachment-dropzone={enableAttachments ? 'true' : undefined}
      $variant={variant}
      $dragging={isDraggingFiles}
      onDragEnter={handleDragEnter}
      onDragOver={handleDragOver}
      onDragLeave={handleDragLeave}
      onDrop={handleDrop}
    >
      <AttachmentDropHint $visible={isDraggingFiles}>
        松开即可上传到本轮分析
      </AttachmentDropHint>
      {enableAttachments && (
        <HiddenFileInput
          ref={fileInputRef}
          type="file"
          multiple
          accept={ASK_PLUS_ATTACHMENT_ACCEPT}
          onChange={onFileInputChange}
        />
      )}
      {(enableCapabilityMenu || enableAttachments || enableMcpPlaceholder) && (
        <ToolActions $variant={variant}>
          {enableCapabilityMenu ? (
            <Dropdown
              overlay={capabilityMenu}
              trigger={['click']}
              visible={capabilityMenuOpen}
              disabled={isDisabled}
              destroyPopupOnHide={false}
              onVisibleChange={(visible) => {
                setCapabilityMenuOpen(visible);
                if (visible)
                  setActiveCapabilityGroupId(defaultCapabilityGroupId);
              }}
            >
              <Tooltip title="添加附件或选择工具">
                <Button size="large" icon={<PlusOutlined />} />
              </Tooltip>
            </Dropdown>
          ) : (
            enableAttachments && (
              <Tooltip title="上传附件">
                <Button
                  size="large"
                  icon={<PaperClipOutlined />}
                  disabled={isDisabled}
                  onClick={() => openFilePicker('goose')}
                />
              </Tooltip>
            )
          )}
          {!enableCapabilityMenu && enableMcpPlaceholder && (
            <Tooltip title="外接 MCP 即将支持">
              <Button size="large" icon={<ApiOutlined />} disabled />
            </Tooltip>
          )}
        </ToolActions>
      )}
      <InputColumn>
        {!!attachments.length && (
          <AttachmentRow>
            {attachments.map((file) => (
              <AttachmentChip
                key={file.id}
                $variant={variant}
                title={`${file.filename} · ${formatAttachmentSize(file.size)}`}
              >
                <AttachmentIconSlot>
                  {iconByAttachmentKind[getAttachmentVisualKind(file.filename)]}
                </AttachmentIconSlot>
                <AttachmentChipText>
                  <AttachmentChipName>{file.filename}</AttachmentChipName>
                  <AttachmentChipMeta>
                    {uploadModeMeta[file.processingMode || 'goose'].label} ·{' '}
                    {formatAttachmentSize(file.size)}
                  </AttachmentChipMeta>
                </AttachmentChipText>
                <AttachmentRemoveButton
                  type="button"
                  aria-label={`移除附件 ${file.filename}`}
                  disabled={isDisabled}
                  onClick={() =>
                    setAttachments((previous) =>
                      previous.filter((item) => item.id !== file.id),
                    )
                  }
                >
                  <CloseOutlined />
                </AttachmentRemoveButton>
              </AttachmentChip>
            ))}
          </AttachmentRow>
        )}
        <StyledTextArea
          ref={$promptInput}
          // disable grammarly
          data-gramm="false"
          size="large"
          autoSize={{ minRows: 1, maxRows: 5 }}
          value={inputValue}
          onInput={syncInputValue}
          onPressEnter={inputEnter}
          onPaste={handlePaste}
          disabled={isDisabled}
          {...textAreaProps}
        />
      </InputColumn>
      <PromptButton
        type="primary"
        size="large"
        icon={<SendOutlined />}
        onClick={handleAsk}
        disabled={isDisabled}
        $variant={variant}
      />
      {showStop && (
        <Tooltip title="停止当前任务">
          <StopButton
            danger
            size="large"
            icon={<StopOutlined />}
            onClick={onStop}
          />
        </Tooltip>
      )}
    </PromptShell>
  );
}
