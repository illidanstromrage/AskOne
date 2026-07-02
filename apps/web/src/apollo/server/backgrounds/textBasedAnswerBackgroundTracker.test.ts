import {
  buildNoSqlThreadAnswer,
  resolveThreadResponseProject,
} from './textBasedAnswerBackgroundTracker';

jest.mock('../services', () => ({
  ThreadResponseAnswerStatus: {
    FETCHING_DATA: 'FETCHING_DATA',
    FINISHED: 'FINISHED',
    FAILED: 'FAILED',
    PREPROCESSING: 'PREPROCESSING',
    STREAMING: 'STREAMING',
  },
}));

describe('text based answer background tracker', () => {
  test('keeps no-sql fallback minimal and avoids local catalog answers', () => {
    const content = buildNoSqlThreadAnswer();

    expect(content).toContain('没有生成可执行 SQL');
    expect(content).not.toContain('当前项目可用的数据如下');
    expect(content).not.toContain('secret_customer_assets');
    expect(content).not.toContain('dwzq_warehouse');
    expect(content).not.toContain('数据库架构为空');
  });

  test('resolves project from the owning thread instead of current request context', async () => {
    const threadRepository = {
      findOneBy: jest.fn().mockResolvedValue({
        id: 73,
        projectId: 29,
      }),
    } as any;
    const projectService = {
      getProjectById: jest.fn().mockResolvedValue({
        id: 29,
        displayName: '数仓',
      }),
      getCurrentProject: jest.fn(),
    } as any;

    const project = await resolveThreadResponseProject({
      threadResponse: { id: 122, threadId: 73, question: '查看数据' } as any,
      threadRepository,
      projectService,
    });

    expect(project).toEqual({ id: 29, displayName: '数仓' });
    expect(threadRepository.findOneBy).toHaveBeenCalledWith({ id: 73 });
    expect(projectService.getProjectById).toHaveBeenCalledWith(29);
    expect(projectService.getCurrentProject).not.toHaveBeenCalled();
  });

  test('fails clearly when the owning thread is missing', async () => {
    await expect(
      resolveThreadResponseProject({
        threadResponse: { id: 122, threadId: 999, question: '查看数据' } as any,
        threadRepository: {
          findOneBy: jest.fn().mockResolvedValue(null),
        } as any,
        projectService: { getProjectById: jest.fn() } as any,
      }),
    ).rejects.toThrow('Thread 999 not found');
  });
});
