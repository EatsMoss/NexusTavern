import { Liquid, Parser, Tokenizer, TokenKind } from 'liquidjs';

const liquid = new Liquid({
  templates: Object.create(null),
  ownPropertyOnly: true,
  strictVariables: true,
  strictFilters: true,
});
for (const tag of ['include', 'render', 'layout']) delete liquid.tags[tag];

class PromptTokenizer extends Tokenizer {
  constructor(source, macros) {
    super(source, liquid.options.operators);
    this.macros = macros;
  }

  readToDelimiter(delimiter, quoted) {
    // Card arguments contain prose, not Liquid string literals.
    if (quoted) {
      const start = this.p + liquid.options.outputDelimiterLeft.length;
      const offset = this.input[start] === '-' ? start + 1 : start;
      if (this.macros.hasArgument(this.input, offset)) {
        return super.readToDelimiter(delimiter, false);
      }
    }
    return super.readToDelimiter(delimiter, quoted);
  }

  readOutputToken(options) {
    const token = super.readOutputToken(options);
    if (this.macros.trimsWhitespace(token.content)) {
      token.trimLeft = token.trimRight = true;
    }
    return token;
  }
}

class PromptParser extends Parser {
  constructor(macros, maxOutput) {
    super(liquid);
    this.macros = macros;
    this.maxOutput = maxOutput;
  }

  parseToken(token, remaining) {
    const { macros, maxOutput } = this;
    let node;
    if (token.kind === TokenKind.Output && macros.hasArgument(token.content)) {
      node = { render: () => macros.expand(token.content) };
    } else if (token.kind === TokenKind.HTML) {
      const text = macros.expandText(token.getContent());
      node = { render: () => text };
    } else {
      node = super.parseToken(token, remaining);
    }

    // Liquid's allocation limit excludes plain writes and capture buffers.
    return {
      token,
      *render(ctx, emitter) {
        const result = yield node.render(ctx, emitter);
        if (emitter.buffer.length + (result?.length || 0) > maxOutput) {
          throw new Error('Prompt output exceeds the character limit');
        }
        return result;
      },
    };
  }
}

export default function renderLiquid({ source, scope, macros, limits }) {
  const tokenizer = new PromptTokenizer(source, macros);
  const parser = new PromptParser(macros, limits.outputChars);
  const nodes = parser.parseTokens(tokenizer.readTopLevelTokens(liquid.options));
  return liquid.renderSync(nodes, scope, {
    globals: macros.names,
    memoryLimit: limits.memory,
    renderLimit: limits.renderMs,
  });
}
