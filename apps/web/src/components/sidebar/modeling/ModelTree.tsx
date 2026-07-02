import { useEffect, useMemo, useState } from 'react';
import type { Key } from 'react';
import { Button, Input, message, Modal, Space } from 'antd';
import Checkbox from 'antd/lib/checkbox';
import { useApolloClient } from '@apollo/client';
import { DataNode } from 'antd/es/tree';
import { DiagramModel } from '@/utils/data';
import { getNodeTypeIcon } from '@/utils/nodeType';
import {
  createTreeGroupNode,
  getColumnNode,
  GroupActionButton,
} from '@/components/sidebar/utils';
import useModalAction from '@/hooks/useModalAction';
import LabelTitle from '@/components/sidebar/LabelTitle';
import EditOutlined from '@ant-design/icons/EditOutlined';
import FolderOutlined from '@ant-design/icons/FolderOutlined';
import PlusOutlined from '@ant-design/icons/PlusOutlined';
import WarningOutlined from '@ant-design/icons/WarningOutlined';
import ReloadOutlined from '@ant-design/icons/ReloadOutlined';
import SearchOutlined from '@ant-design/icons/SearchOutlined';
import TagsOutlined from '@ant-design/icons/TagsOutlined';
import { StyledSidebarTree } from '@/components/sidebar/Modeling';
import SchemaChangeModal from '@/components/modals/SchemaChangeModal';
import {
  SchemaChange,
  SchemaChangeType,
} from '@/apollo/client/graphql/__types__';
import {
  useResolveSchemaChangeMutation,
  useSchemaChangeQuery,
  useTriggerDataSourceDetectionMutation,
} from '@/apollo/client/graphql/dataSource.generated';
import { DIAGRAM } from '@/apollo/client/graphql/diagram';
import { LIST_MODELS } from '@/apollo/client/graphql/model';
import { useDeleteModelMutation } from '@/apollo/client/graphql/model.generated';
import { useUpdateModelMetadataMutation } from '@/apollo/client/graphql/metadata.generated';
import { getRelativeTime } from '@/utils/time';
import {
  collectModelsInFolder,
  collectModelFolderKeys,
  filterModelsForTreeSearch,
  getModelMutationId,
  getModelTreeFolderPath,
  normalizeModelFolder,
} from './ModelTreeModel';

interface Props {
  [key: string]: any;
  models: DiagramModel[];
  onOpenModelDrawer?: () => void;
  canEdit?: boolean;
}

const getHasSchemaChange = (schemaChange: SchemaChange) => {
  return [
    schemaChange?.deletedTables,
    schemaChange?.deletedColumns,
    schemaChange?.modifiedColumns,
  ].some((changes) => !!changes);
};

export default function ModelTree(props: Props) {
  const { onOpenModelDrawer, models, canEdit = true } = props;
  const client = useApolloClient();
  const [searchText, setSearchText] = useState('');
  const [searchOpen, setSearchOpen] = useState(false);
  const [expandedKeys, setExpandedKeys] = useState<Key[]>([]);
  const [selectedModelIds, setSelectedModelIds] = useState<number[]>([]);

  const schemaChangeModal = useModalAction();
  const [triggerDataSourceDetection, { loading: isDetecting }] =
    useTriggerDataSourceDetectionMutation({
      onError: (error) => console.error(error),
      onCompleted: async (data) => {
        if (data.triggerDataSourceDetection) {
          message.warning('检测到数据源结构变化。');
        } else {
          message.success('未检测到结构变化。');
        }
        await refetchSchemaChange();
      },
    });
  const [resolveSchemaChange, { loading: isResolving }] =
    useResolveSchemaChangeMutation({
      onError: (error) => console.error(error),
      onCompleted: async (_, options) => {
        const { type } = options.variables?.where;
        if (type === SchemaChangeType.DELETED_TABLES) {
          message.success('源表删除影响已处理。');
        } else if (type === SchemaChangeType.DELETED_COLUMNS) {
          message.success('源字段删除影响已处理。');
        }

        const { data } = await refetchSchemaChange();
        // if all schema changes are resolved, close the modal
        if (!getHasSchemaChange(data.schemaChange)) {
          schemaChangeModal.closeModal();
        }
      },
      refetchQueries: [{ query: DIAGRAM }, { query: LIST_MODELS }],
    });
  const [updateModelMetadata] = useUpdateModelMetadataMutation({
    onError: (error) => console.error(error),
  });
  const [deleteModel] = useDeleteModelMutation({
    onError: (error) => console.error(error),
  });
  const { data: schemaChangeData, refetch: refetchSchemaChange } =
    useSchemaChangeQuery({
      fetchPolicy: 'cache-and-network',
    });
  const hasSchemaChange = useMemo(
    () => getHasSchemaChange(schemaChangeData?.schemaChange),
    [schemaChangeData],
  );
  const onOpenSchemaChange = () => {
    schemaChangeModal.openModal();
  };
  const onResolveSchemaChange = (type: SchemaChangeType) => {
    resolveSchemaChange({ variables: { where: { type } } });
  };

  const renameFolder = (fromPath: string) => {
    let nextFolder = fromPath;
    Modal.confirm({
      title: '重命名模型文件夹',
      content: (
        <Input
          autoFocus
          defaultValue={fromPath}
          placeholder="例如：业务域/主题域"
          onChange={(event) => {
            nextFolder = event.target.value;
          }}
        />
      ),
      okText: '保存',
      cancelText: '取消',
      onOk: async () => {
        const toPath = normalizeModelFolder(nextFolder);
        if (toPath === fromPath) return;
        const response = await fetch('/api/model-folders/rename', {
          method: 'PUT',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify({ fromPath, toPath }),
        });
        const body = await response.json().catch(() => ({}));
        if (!response.ok) throw new Error(body.error || '文件夹重命名失败');
        message.success('模型文件夹已重命名');
        await client.refetchQueries({ include: [DIAGRAM] });
      },
    });
  };

  const batchProcessModels = (targetModels: DiagramModel[], title: string) => {
    let nextFolder = '';
    let shouldDelete = false;
    const mutationModels = targetModels
      .map((model) => ({ model, mutationId: getModelMutationId(model) }))
      .filter((item) => item.mutationId !== null) as Array<{
      model: DiagramModel;
      mutationId: number;
    }>;

    Modal.confirm({
      title,
      width: 520,
      content: (
        <Space direction="vertical" size={16} style={{ width: '100%' }}>
          <div>
            将处理 {mutationModels.length} 个已选择的数据模型。
            {mutationModels.length !== targetModels.length
              ? ` 有 ${targetModels.length - mutationModels.length} 个模型缺少后端 ID，已自动跳过。`
              : ''}
          </div>
          <Input
            placeholder="移动到新文件夹，可留空；例如：经营/订单"
            onChange={(event) => {
              nextFolder = event.target.value;
            }}
          />
          <Checkbox
            onChange={(event) => {
              shouldDelete = event.target.checked;
            }}
          >
            删除这些模型
          </Checkbox>
        </Space>
      ),
      okText: '执行',
      cancelText: '取消',
      onOk: async () => {
        const targetFolderPath = nextFolder.trim()
          ? normalizeModelFolder(nextFolder)
          : '';
        const shouldMoveFolder = Boolean(targetFolderPath);

        if (!mutationModels.length) {
          message.info('没有可处理的模型');
          return;
        }
        if (shouldDelete) {
          await Promise.all(
            mutationModels.map(({ mutationId }) =>
              deleteModel({
                variables: { where: { id: mutationId } },
              }),
            ),
          );
          setSelectedModelIds([]);
          message.success(`已删除 ${mutationModels.length} 个模型`);
          await client.refetchQueries({ include: [DIAGRAM, LIST_MODELS] });
          return;
        }
        if (!shouldMoveFolder) {
          message.info('没有需要保存的批量变更');
          return;
        }

        await Promise.all(
          mutationModels.map(({ mutationId }) =>
            updateModelMetadata({
              variables: {
                where: { id: mutationId },
                data: {
                  folderPath: targetFolderPath,
                },
              },
            }),
          ),
        );

        message.success(`已批量更新 ${mutationModels.length} 个模型`);
        await client.refetchQueries({ include: [DIAGRAM, LIST_MODELS] });
      },
    });
  };

  const batchProcessFolder = (folderPath: string) => {
    batchProcessModels(
      collectModelsInFolder(visibleModels, folderPath),
      `批量处理文件夹：${folderPath}`,
    );
  };

  const getModelGroupNode = createTreeGroupNode({
    groupName: canEdit ? '数据模型' : '我的数据模型',
    groupKey: 'models',
    actions: [
      {
        key: 'toggle-model-search',
        icon: () => (
          <SearchOutlined
            title="搜索模型"
            onClick={(event) => {
              event.stopPropagation();
              if (searchOpen) setSearchText('');
              setSearchOpen((value) => !value);
            }}
          />
        ),
      },
      ...(canEdit
        ? [
            {
              key: 'trigger-schema-detection',
              disabled: isDetecting,
              icon: () => (
                <ReloadOutlined
                  spin={isDetecting}
                  title={
                    schemaChangeData?.schemaChange.lastSchemaChangeTime
                      ? `最近刷新 ${getRelativeTime(schemaChangeData?.schemaChange.lastSchemaChangeTime)}`
                      : ''
                  }
                  onClick={() => triggerDataSourceDetection()}
                />
              ),
            },
            {
              key: 'add-model',
              render: () => (
                <GroupActionButton
                  data-guideid="add-model"
                  data-testid="add-model"
                  icon={<PlusOutlined />}
                  size="small"
                  onClick={() => onOpenModelDrawer?.()}
                >
                  新建
                </GroupActionButton>
              ),
            },
          ]
        : []),
    ],
  });

  const [tree, setTree] = useState<DataNode[]>(getModelGroupNode());
  const visibleModels = useMemo(
    () => filterModelsForTreeSearch(models, searchText),
    [models, searchText],
  );
  const selectedModels = useMemo(() => {
    const selected = new Set(selectedModelIds);
    return models.filter((model) => {
      const mutationId = getModelMutationId(model);
      return mutationId !== null && selected.has(mutationId);
    });
  }, [models, selectedModelIds]);
  const searchExpandedKeys = useMemo(
    () => (searchText.trim() ? collectModelFolderKeys(visibleModels) : []),
    [visibleModels, searchText],
  );
  const toggleFolder = (folderPath: string) => {
    if (searchText.trim() || props.expandedKeys) return;
    const folderKey = `folder:${folderPath}`;
    setExpandedKeys((keys) =>
      keys.includes(folderKey)
        ? keys.filter((key) => key !== folderKey)
        : [...keys, folderKey],
    );
  };

  const toggleModelSelection = (model: DiagramModel, checked: boolean) => {
    const mutationId = getModelMutationId(model);
    if (mutationId === null) return;
    setSelectedModelIds((ids) => {
      const next = new Set(ids);
      if (checked) {
        next.add(mutationId);
      } else {
        next.delete(mutationId);
      }
      return Array.from(next);
    });
  };

  useEffect(() => {
    const existingIds = new Set(
      models
        .map((model) => getModelMutationId(model))
        .filter((value): value is number => value !== null),
    );
    setSelectedModelIds((ids) => ids.filter((id) => existingIds.has(id)));
  }, [models]);

  useEffect(() => {
    setTree((_tree) =>
      getModelGroupNode({
        quotaUsage: searchText.trim() ? visibleModels.length : models.length,
        appendSlot: hasSchemaChange && (
          <span className="adm-actionIcon mx-2" onClick={onOpenSchemaChange}>
            <WarningOutlined
              className="orange-5"
              title="查看数据源结构变化影响"
            />
          </span>
        ),
        children: buildFolderNodes(
          visibleModels,
          canEdit ? renameFolder : undefined,
          canEdit ? batchProcessFolder : undefined,
          toggleFolder,
          canEdit
            ? {
                selectedModelIds,
                onToggleModel: toggleModelSelection,
              }
            : undefined,
        ),
      }),
    );
  }, [
    models,
    visibleModels,
    searchText,
    hasSchemaChange,
    schemaChangeData,
    isDetecting,
    canEdit,
    searchOpen,
    selectedModelIds,
  ]);

  const displayedExpandedKeys = searchText.trim()
    ? searchExpandedKeys
    : props.expandedKeys || expandedKeys;

  return (
    <>
      {(searchOpen || searchText.trim()) && (
        <div style={{ padding: '0 12px 8px' }}>
          <Input.Search
            allowClear
            autoFocus
            size="small"
            placeholder="搜索模型、表名或目录"
            value={searchText}
            onChange={(event) => setSearchText(event.target.value)}
            onSearch={(value) => setSearchText(value)}
          />
        </div>
      )}
      {canEdit && selectedModels.length > 0 && (
        <div style={{ padding: '0 12px 8px' }}>
          <Space size={8} wrap>
            <span className="gray-7 text-xs">
              已选 {selectedModels.length} 个模型
            </span>
            <Button
              size="small"
              onClick={() =>
                batchProcessModels(selectedModels, '批量处理已选模型')
              }
            >
              批量操作
            </Button>
            <Button size="small" onClick={() => setSelectedModelIds([])}>
              清空
            </Button>
          </Space>
        </div>
      )}
      <StyledSidebarTree
        {...props}
        treeData={tree}
        expandedKeys={displayedExpandedKeys}
        autoExpandParent={searchText.trim() ? true : props.autoExpandParent}
        onExpand={(keys, info) => {
          props.onExpand?.(keys, info);
          if (!searchText.trim() && !props.expandedKeys) {
            setExpandedKeys(keys);
          }
        }}
      />
      <SchemaChangeModal
        {...schemaChangeModal.state}
        defaultValue={schemaChangeData?.schemaChange}
        payload={{ onResolveSchemaChange, isResolving }}
        onClose={schemaChangeModal.closeModal}
      />
    </>
  );
}

function buildFolderNodes(
  models: DiagramModel[],
  onRenameFolder?: (path: string) => void,
  onBatchFolder?: (path: string) => void,
  onToggleFolder?: (path: string) => void,
  selection?: {
    selectedModelIds: number[];
    onToggleModel: (model: DiagramModel, checked: boolean) => void;
  },
) {
  const root: Record<string, any> = {};

  models.forEach((model) => {
    const folderPath = getModelTreeFolderPath(model);
    const parts = folderPath.split('/');
    let current = root;
    let targetFolder: any = null;
    let currentPath = '';
    parts.forEach((part) => {
      currentPath = currentPath ? `${currentPath}/${part}` : part;
      current[part] ||= {
        name: part,
        path: currentPath,
        folders: {},
        models: [],
      };
      targetFolder = current[part];
      current = current[part].folders;
    });
    targetFolder.models.push(model);
  });

  const toNodes = (folders: Record<string, any>): DataNode[] =>
    Object.values(folders)
      .sort((left: any, right: any) => left.name.localeCompare(right.name))
      .map((folder: any) => ({
        className: 'adm-treeNode adm-treeNode--folder',
        icon: <FolderOutlined />,
        key: `folder:${folder.path}`,
        selectable: false,
        title: (
          <span
            onClick={(event) => {
              event.stopPropagation();
              onToggleFolder?.(folder.path);
            }}
          >
            <LabelTitle
              title={folder.name}
              tooltip={folder.path}
              appendIcon={
                onRenameFolder || onBatchFolder ? (
                  <span>
                    {onBatchFolder && (
                      <TagsOutlined
                        title="批量处理此文件夹模型"
                        onClick={(event) => {
                          event.stopPropagation();
                          onBatchFolder(folder.path);
                        }}
                      />
                    )}
                    {onRenameFolder && (
                      <EditOutlined
                        title="重命名文件夹"
                        onClick={(event) => {
                          event.stopPropagation();
                          onRenameFolder(folder.path);
                        }}
                      />
                    )}
                  </span>
                ) : null
              }
            />
          </span>
        ),
        children: [
          ...toNodes(folder.folders),
          ...folder.models
            .sort((left: DiagramModel, right: DiagramModel) =>
              left.displayName.localeCompare(right.displayName),
            )
            .map((model: DiagramModel) => {
              const nodeKey = model.id;
              const mutationId = getModelMutationId(model);
              const checked =
                mutationId !== null &&
                selection?.selectedModelIds.includes(mutationId);
              const children = getColumnNode(nodeKey, [
                ...model.fields,
                ...model.calculatedFields,
              ]);

              return {
                children,
                className: 'adm-treeNode',
                icon: getNodeTypeIcon({ nodeType: model.nodeType }),
                id: nodeKey,
                isLeaf: false,
                key: nodeKey,
                title: (
                  <Space size={4}>
                    {selection && (
                      <Checkbox
                        checked={checked}
                        disabled={mutationId === null}
                        onClick={(event) => event.stopPropagation()}
                        onChange={(event) =>
                          selection.onToggleModel(model, event.target.checked)
                        }
                      />
                    )}
                    <LabelTitle title={model.displayName} />
                  </Space>
                ),
                type: model.nodeType,
              };
            }),
        ],
      }));

  return toNodes(root);
}
