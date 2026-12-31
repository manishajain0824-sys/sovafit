export type Message = {
  id: string;
  senderId: string;
  body: string;
  imagePaths: string[];
  clientMsgId: string;
  createdAt: string;
  /** The message this one answers; absent for an ordinary message. */
  replyToId?: string | undefined;
};

export type OutboxItem = {
  clientMsgId: string;
  body: string;
  imagePaths: string[];
  createdAt: string;
  state: 'sending' | 'failed';
  /** The message this one answers, while it waits to be sent. */
  replyToId?: string | undefined;
};
