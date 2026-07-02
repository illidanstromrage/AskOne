import axios from 'axios';
import { getConfig } from '@/apollo/server/config';
import {
  clearPlatformConfigValueCache,
  getPlatformConfigValue,
} from './platformConfig';

jest.mock('axios');
jest.mock('@/apollo/server/config', () => ({
  getConfig: jest.fn(),
}));

const mockedAxios = axios as jest.Mocked<typeof axios>;
const mockedGetConfig = getConfig as jest.Mock;

describe('platform config cache', () => {
  beforeEach(() => {
    jest.resetAllMocks();
    mockedGetConfig.mockReturnValue({
      wrenMetadataEndpoint: 'http://metadata.local',
      wrenMetadataServiceToken: 'metadata-token',
    });
    clearPlatformConfigValueCache();
  });

  test('can bypass the ttl cache for freshness-sensitive reads', async () => {
    mockedAxios.get
      .mockResolvedValueOnce({ data: { value: { members: [] } } })
      .mockResolvedValueOnce({
        data: {
          value: {
            members: [{ email: 'fresh-member@example.com' }],
          },
        },
      });

    await getPlatformConfigValue('user', 'default');
    const value = await getPlatformConfigValue('user', 'default', {
      cache: false,
    });

    expect(value.members).toEqual([{ email: 'fresh-member@example.com' }]);
    expect(mockedAxios.get).toHaveBeenCalledTimes(2);
  });
});
