import { DiagramModel } from '@/utils/data';

export const DEFAULT_MODEL_FOLDER = '默认文件夹';

export const normalizeModelFolder = (value?: string) => {
  const normalized = String(value || '')
    .split('/')
    .map((part) => part.trim())
    .filter(Boolean)
    .join('/');
  return normalized || DEFAULT_MODEL_FOLDER;
};

export const filterModelsForTreeSearch = (
  models: DiagramModel[],
  searchText: string,
) => {
  const keyword = searchText.trim().toLowerCase();
  if (!keyword) return models;

  return models.filter((model: any) =>
    [
      model.displayName,
      model.referenceName,
      model.sourceTableName,
      model.tableName,
      model.name,
      getModelTreeFolderPath(model),
    ]
      .filter(Boolean)
      .some((value) => String(value).toLowerCase().includes(keyword)),
  );
};

export const getModelMutationId = (model: any) => {
  const value = model?.modelId ?? model?.id;
  const number = Number(value);
  return Number.isFinite(number) ? number : null;
};

export const getModelTreeFolderPath = (model: any) =>
  normalizeModelFolder(model?.folderPath);

export const collectModelFolderKeys = (models: DiagramModel[]) => {
  const keys = new Set<string>();

  models.forEach((model: any) => {
    let currentPath = '';
    getModelTreeFolderPath(model)
      .split('/')
      .forEach((part) => {
        currentPath = currentPath ? `${currentPath}/${part}` : part;
        keys.add(`folder:${currentPath}`);
      });
  });

  return Array.from(keys);
};

export const collectModelsInFolder = (
  models: DiagramModel[],
  folderPath: string,
) => {
  const normalizedFolderPath = normalizeModelFolder(folderPath);

  return models.filter((model) => {
    const modelFolderPath = getModelTreeFolderPath(model);
    return (
      modelFolderPath === normalizedFolderPath ||
      modelFolderPath.startsWith(`${normalizedFolderPath}/`)
    );
  });
};
