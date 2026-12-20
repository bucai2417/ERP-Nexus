import { Result } from 'antd';

export function Placeholder({ title }: { title: string }) {
  return (
    <Result
      status="info"
      title={`${title}模块建设中`}
      subTitle="该模块已纳入规格书 roadmap；完成后将提供真实数据模型、权限校验与业务状态流转，不提供演示假数据。"
    />
  );
}
