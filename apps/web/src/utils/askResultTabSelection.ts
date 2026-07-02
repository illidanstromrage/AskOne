export type ResultTabKey = 'data' | 'sql' | 'chart';

const EXPLICIT_CHART_RESULT_RE =
  /(结果卡片|报表卡片|图表|可视化|画图|绘图|画出来|画一下|画下|走势图|趋势图|折线图|柱状图|条形图|饼图|环图|圆环图|散点图|面积图|热力图|占比|比例|份额|比重|结构|构成|chart|visuali[sz]ation|visuali[sz]e|plot|graph|pie|donut|bar|line)/i;

export const isExplicitChartResultRequest = (value: any) =>
  EXPLICIT_CHART_RESULT_RE.test(String(value || ''));

export const getDefaultResultTabKey = ({
  question,
  visibleHasSqlResult,
  visibleHasSql,
  visibleHasChart,
}: {
  question?: any;
  visibleHasSqlResult?: boolean;
  visibleHasSql?: boolean;
  visibleHasChart?: boolean;
}): ResultTabKey => {
  if (visibleHasChart && isExplicitChartResultRequest(question)) {
    return 'chart';
  }
  if (visibleHasSqlResult) return 'data';
  if (visibleHasSql) return 'sql';
  return 'chart';
};
