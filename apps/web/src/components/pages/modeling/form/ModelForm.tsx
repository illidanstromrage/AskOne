import { useEffect, useMemo, useState } from 'react';
import { Alert, Button, Form, FormInstance, Select } from 'antd';
import { TransferItem } from 'antd/es/transfer';
import { isEmpty } from 'lodash';
import { FORM_MODE } from '@/utils/enum';
import { DiagramModelField } from '@/utils/data';
import { ERROR_TEXTS } from '@/utils/error';
import { DrawerAction } from '@/hooks/useDrawerAction';
import { Loading } from '@/components/PageLoading';
import TableTransfer, {
  defaultColumns,
} from '@/components/table/TableTransfer';
import { useListDataSourceTablesQuery } from '@/apollo/client/graphql/dataSource.generated';
import { useListModelsQuery } from '@/apollo/client/graphql/model.generated';
import { CompactTable, CompactColumn } from '@/apollo/client/graphql/__types__';

const { Option } = Select;

const FormFieldKey = {
  SOURCE_TABLE: 'sourceTableName',
  COLUMNS: 'fields',
  PRIMARY_KEYS: 'primaryKeys',
};

type Props = Pick<DrawerAction, 'defaultValue' | 'formMode'> & {
  form: FormInstance;
  visible?: boolean;
};

const primaryKeyValidator =
  (selectedColumns: string[]) =>
  async (_rule: any, value: string | string[] = []) => {
    const primaryKeys = Array.isArray(value) ? value : value ? [value] : [];
    const invalidKeys = primaryKeys.filter(
      (key) => !selectedColumns.includes(key),
    );
    if (invalidKeys.length) {
      return Promise.reject(
        ERROR_TEXTS.MODELING_CREATE_MODEL.PRIMARY_KEY.INVALID,
      );
    }

    return Promise.resolve();
  };

export default function ModelForm(props: Props) {
  const { defaultValue, form, formMode, visible = true } = props;

  const [selectedColumns, setSelectedColumns] = useState<string[]>([]);
  const [sourceTableName, setSourceTableName] = useState<string>(undefined);
  const sourceTableFieldValue = Form.useWatch(FormFieldKey.SOURCE_TABLE, form);

  const isUpdateMode = formMode === FORM_MODE.EDIT;

  const { data: listModelsQueryResult, loading: listModelsQueryLoading } =
    useListModelsQuery({
      fetchPolicy: 'cache-and-network',
      skip: isUpdateMode || !visible,
    });

  const {
    data,
    loading: fetching,
    error: dataSourceTablesError,
    refetch: refetchDataSourceTables,
  } = useListDataSourceTablesQuery({
    fetchPolicy: 'cache-and-network',
    skip: !visible,
  });

  const dataSourceTables = data?.listDataSourceTables || [];
  const existingModels = listModelsQueryResult?.listModels;
  const inUsedModelList = useMemo(
    () => (existingModels || []).map((model) => model.sourceTableName),
    [existingModels],
  );

  useEffect(() => {
    if (isUpdateMode) return;

    // for create mode, reset selected columns when source table changes
    setSelectedColumns([]);
    form.resetFields([FormFieldKey.PRIMARY_KEYS]);
  }, [formMode, sourceTableName]);

  // for create mode
  useEffect(() => {
    if (sourceTableFieldValue) {
      setSourceTableName(sourceTableFieldValue);
    }
  }, [sourceTableFieldValue]);

  const columns: Array<{
    key: string;
    name: string;
    type: string;
  }> = useMemo(() => {
    if (isEmpty(sourceTableName)) return [];

    const table = dataSourceTables.find(
      (table) => table.name === sourceTableName,
    )!;
    if (!table) return [];

    return table.columns.map((column: CompactColumn) => ({
      ...column,
      key: column.name,
    }));
  }, [dataSourceTables, sourceTableName]);

  useEffect(() => {
    if (defaultValue) {
      const fields: string[] = defaultValue.fields
        .map(
          (field: DiagramModelField) =>
            field.sourceColumnName || field.referenceName,
        )
        .filter((col) => columns.find((c) => c.name === col));

      const primaryKeys = defaultValue.fields
        .filter((field: DiagramModelField) => field.isPrimaryKey)
        .map(
          (field: DiagramModelField) =>
            field.sourceColumnName || field.referenceName,
        )
        .filter((col) => columns.find((c) => c.name === col));

      form.setFieldsValue({
        [FormFieldKey.COLUMNS]: fields,
        [FormFieldKey.PRIMARY_KEYS]: primaryKeys,
      });

      setSourceTableName(defaultValue.sourceTableName);
      setSelectedColumns(fields);
    }
  }, [defaultValue, form, columns]);

  const tableOptions: JSX.Element[] = dataSourceTables.map(
    (table: CompactTable) => {
      const disabled = inUsedModelList.includes(table.name);
      const option = {
        disabled,
        children: table.name,
        value: table.name,
      };

      return <Option {...option} key={option.value} />;
    },
  );

  const onChangeColumns = (newKeys: string[]) => {
    setSelectedColumns(newKeys);
    const primaryKeys = form.getFieldValue(FormFieldKey.PRIMARY_KEYS) || [];
    form.setFieldsValue({
      [FormFieldKey.PRIMARY_KEYS]: primaryKeys.filter((key: string) =>
        newKeys.includes(key),
      ),
    });
  };

  const dataSourceTablesLoading = fetching || listModelsQueryLoading;

  return (
    <>
      <Form form={form} layout="vertical">
        {dataSourceTablesError && (
          <Alert
            style={{ marginBottom: 16 }}
            type="warning"
            showIcon
            message="数据表加载失败"
            description="请确认项目数据源连接正常，或稍后重试。"
            action={
              <Button
                size="small"
                onClick={() => refetchDataSourceTables()}
                loading={fetching}
              >
                重试
              </Button>
            }
          />
        )}
        {!isUpdateMode && (
          <div>
            <Form.Item
              label="选择数据表"
              name={FormFieldKey.SOURCE_TABLE}
              required
              rules={[
                {
                  required: true,
                  message: ERROR_TEXTS.MODELING_CREATE_MODEL.TABLE.REQUIRED,
                },
              ]}
            >
              <Select
                aria-label="Select a table"
                getPopupContainer={(trigger) => trigger.parentElement!}
                placeholder="请选择数据表"
                showSearch
                optionFilterProp="children"
                filterOption={(inputValue, option) =>
                  String(option?.children || '')
                    .toLowerCase()
                    .includes(inputValue.toLowerCase())
                }
                loading={dataSourceTablesLoading}
                disabled={isUpdateMode}
                virtual
              >
                {tableOptions}
              </Select>
            </Form.Item>
          </div>
        )}
        <Loading spinning={isUpdateMode ? dataSourceTablesLoading : false}>
          <Form.Item
            label="选择字段"
            name={FormFieldKey.COLUMNS}
            rules={[
              {
                required: true,
                message: ERROR_TEXTS.MODELING_CREATE_MODEL.COLUMNS.REQUIRED,
              },
            ]}
          >
            <TableTransfer
              dataSource={columns}
              targetKeys={selectedColumns}
              onChange={onChangeColumns}
              filterOption={(inputValue: string, item: TransferItem) =>
                item.name.toLowerCase().indexOf(inputValue.toLowerCase()) !==
                  -1 ||
                item.type.toLowerCase().indexOf(inputValue.toLowerCase()) !== -1
              }
              leftColumns={defaultColumns}
              rightColumns={defaultColumns}
              titles={['可选字段', '已选字段']}
              showSearch
            />
          </Form.Item>
        </Loading>
        <Form.Item
          label="选择主键（可多选）"
          name={FormFieldKey.PRIMARY_KEYS}
          rules={[
            {
              validator: primaryKeyValidator(selectedColumns),
            },
          ]}
        >
          <Select
            aria-label="Select primary key"
            getPopupContainer={(trigger) => trigger.parentElement!}
            placeholder="请选择字段"
            showSearch
            allowClear
            mode="multiple"
            maxTagCount="responsive"
          >
            {selectedColumns.map((column) => (
              <Option key={column} value={column}>
                {column}
              </Option>
            ))}
          </Select>
        </Form.Item>
      </Form>
    </>
  );
}
