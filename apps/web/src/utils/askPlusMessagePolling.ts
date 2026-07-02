export const shouldPollAskPlusMessages = ({
  hasProcessing,
  sending: _sending,
}: {
  hasProcessing: boolean;
  sending: boolean;
}) => hasProcessing;
