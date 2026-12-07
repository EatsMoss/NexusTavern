export const USER_MESSAGE_PROMPT_ID = '__nexus_user_message__';

export function readUserMessageTemplate(data = {}) {
  const template = data?.extensions?.nexustavern?.userMessage;
  return {
    prefix: typeof template?.prefix === 'string' ? template.prefix : '',
    postfix: typeof template?.postfix === 'string' ? template.postfix : '',
  };
}

export function writeUserMessageTemplate(data = {}, template = {}) {
  return {
    ...data,
    extensions: {
      ...data.extensions,
      nexustavern: {
        ...data.extensions?.nexustavern,
        userMessage: {
          prefix: String(template.prefix ?? ''),
          postfix: String(template.postfix ?? ''),
        },
      },
    },
  };
}

export function buildUserMessagePrompt(data = {}) {
  const { prefix, postfix } = readUserMessageTemplate(data);
  return {
    identifier: USER_MESSAGE_PROMPT_ID,
    name: 'User Message',
    role: 'user',
    enabled: true,
    isUserMessage: true,
    prefix,
    postfix,
  };
}

export function wrapUserMessage(content, template, resolve = (text) => text) {
  return `${resolve(template.prefix)}${content}${resolve(template.postfix)}`;
}