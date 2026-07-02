import styled from 'styled-components';
import SidebarTree, { sidebarCommonStyle } from './SidebarTree';
import ModelTree from './modeling/ModelTree';
import { Diagram } from '@/utils/data';
import ViewTree from './modeling/ViewTree';

export const StyledSidebarTree = styled(SidebarTree)`
  ${sidebarCommonStyle}

  .adm-treeNode {
    .ant-tree-title {
      display: inline-flex;
      flex-wrap: nowrap;
      min-width: 1px;
      flex-grow: 0;
    }
  }
`;

export interface Props {
  data: Diagram;
  onOpenModelDrawer?: () => void;
  onSelect: (selectKeys) => void;
  canEdit?: boolean;
}

export default function Modeling(props: Props) {
  const { data, onSelect, onOpenModelDrawer, canEdit = true } = props;
  const { models = [], views = [] } = data || {};

  return (
    <>
      <ModelTree
        models={models}
        onSelect={onSelect}
        selectedKeys={[]}
        onOpenModelDrawer={onOpenModelDrawer}
        canEdit={canEdit}
      />
      <ViewTree
        views={views}
        onSelect={onSelect}
        selectedKeys={[]}
        canEdit={canEdit}
      />
    </>
  );
}
