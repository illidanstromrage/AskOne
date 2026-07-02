const TRANSIENT_NETWORK_MESSAGE_RE =
  /(load failed|failed to fetch|networkerror|network request failed|connection.*(lost|reset|closed|refused)|fetch.*failed)/i;

const getErrorMessage = (error: any) =>
  String(
    error?.networkError?.message ||
      error?.message ||
      error?.cause?.message ||
      error ||
      '',
  );

const hasHttpStatus = (error: any) =>
  Boolean(
    error?.networkError?.statusCode ||
      error?.networkError?.status ||
      error?.networkError?.response?.status ||
      error?.statusCode ||
      error?.status,
  );

export const isTransientNetworkError = (error: any) =>
  !hasHttpStatus(error) &&
  TRANSIENT_NETWORK_MESSAGE_RE.test(getErrorMessage(error));
