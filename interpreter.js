
"use strict";

/*
 * TX Programming Language
 * Interpreter v0.1.0
 *
 * Executes TX code locally.
 * No eval(), no Function(), no external dependencies.
 */

const TXInterpreter = (() => {
  const VERSION = "0.1.0";

  class TXError extends Error {
    constructor(message, token) {
      super(message);
      this.name = "TXError";
      this.line = token ? token.line : 1;
      this.column = token ? token.column : 1;
    }
  }

  // ----------------------------------
  // 1. TOKENIZER
  // ----------------------------------

  function tokenize(source) {
    const tokens = [];
    let i = 0;
    let line = 1;
    let column = 1;

    function advance() {
      const char = source[i++];
      if (char === "\n") {
        line++;
        column = 1;
      } else {
        column++;
      }
      return char;
    }

    function add(type, value, tokenLine, tokenColumn) {
      tokens.push({
        type,
        value,
        line: tokenLine,
        column: tokenColumn
      });
    }

    while (i < source.length) {
      const char = source[i];
      const next = source[i + 1];

      if (/\s/.test(char)) {
        advance();
        continue;
      }

      const startLine = line;
      const startColumn = column;

      // Line comments
      if (char === "/" && next === "/") {
        while (i < source.length && source[i] !== "\n") {
          advance();
        }
        continue;
      }

      // Block comments
      if (char === "/" && next === "*") {
        advance();
        advance();

        let closed = false;

        while (i < source.length) {
          if (source[i] === "*" && source[i + 1] === "/") {
            advance();
            advance();
            closed = true;
            break;
          }
          advance();
        }

        if (!closed) {
          throw new TXError(
            "Unclosed block comment.",
            { line: startLine, column: startColumn }
          );
        }
        continue;
      }

      // Identifiers and keywords
      if (/[a-zA-Z_$]/.test(char)) {
        let value = "";

        while (i < source.length && /[\w$]/.test(source[i])) {
          value += advance();
        }

        add("identifier", value, startLine, startColumn);
        continue;
      }

      // Numbers
      if (/[0-9]/.test(char)) {
        let value = "";

        while (i < source.length && /[0-9]/.test(source[i])) {
          value += advance();
        }

        if (source[i] === "." && /[0-9]/.test(source[i + 1] || "")) {
          value += advance();

          while (i < source.length && /[0-9]/.test(source[i])) {
            value += advance();
          }
        }

        const number = Number(value);

        if (!Number.isFinite(number)) {
          throw new TXError(
            "Invalid number.",
            { line: startLine, column: startColumn }
          );
        }

        add("number", number, startLine, startColumn);
        continue;
      }

      // Strings
      if (char === '"' || char === "'") {
        const quote = advance();
        let value = "";
        let closed = false;

        while (i < source.length) {
          const current = advance();

          if (current === quote) {
            closed = true;
            break;
          }

          if (current === "\n") {
            throw new TXError(
              "Unexpected newline inside string.",
              { line: startLine, column: startColumn }
            );
          }

          if (current === "\\") {
            if (i >= source.length) break;

            const escaped = advance();
            const escapes = {
              n: "\n",
              r: "\r",
              t: "\t",
              "\\": "\\",
              '"': '"',
              "'": "'"
            };

            value += Object.prototype.hasOwnProperty.call(
              escapes,
              escaped
            ) ? escapes[escaped] : escaped;
          } else {
            value += current;
          }
        }

        if (!closed) {
          throw new TXError(
            "Unclosed string.",
            { line: startLine, column: startColumn }
          );
        }

        add("string", value, startLine, startColumn);
        continue;
      }

      // Two-character operators
      const two = source.slice(i, i + 2);

      if (["==", "!=", "<=", ">="].includes(two)) {
        advance();
        advance();
        add("operator", two, startLine, startColumn);
        continue;
      }

      // Single-character symbols
      if ("+-*/%=(){}:;,.<>!".includes(char)) {
        advance();

        const type = "+-*/%=<>!".includes(char)
          ? "operator"
          : "punctuation";

        add(type, char, startLine, startColumn);
        continue;
      }

      throw new TXError(
        `Unexpected character '${char}'.`,
        { line: startLine, column: startColumn }
      );
    }

    tokens.push({
      type: "eof",
      value: "",
      line,
      column
    });

    return tokens;
  }

  // ----------------------------------
  // 2. PARSER
  // ----------------------------------

  function parse(tokens) {
    let position = 0;

    function current() {
      return tokens[position];
    }

    function check(value) {
      return current().value === value;
    }

    function consume() {
      return tokens[position++];
    }

    function expect(value) {
      if (!check(value)) {
        throw new TXError(
          `Expected '${value}', found '${current().value || "end of file"}'.`,
          current()
        );
      }
      return consume();
    }

    function optionalSemicolon() {
      if (check(";")) consume();
    }

    function parseProgram() {
      const statements = [];

      while (current().type !== "eof") {
        const before = position;
        statements.push(parseStatement());

        if (position === before) {
          throw new TXError("Parser made no progress.", current());
        }
      }

      return statements;
    }

    function parseStatement() {
      if (check("let") || check("const")) {
        return parseDeclaration();
      }

      if (check("console")) {
        return parseConsoleLog();
      }

      if (
        current().type === "identifier" &&
        tokens[position + 1] &&
        tokens[position + 1].value === "="
      ) {
        return parseAssignment();
      }

      throw new TXError(
        `Unexpected statement '${current().value}'.`,
        current()
      );
    }

    function parseDeclaration() {
      const keyword = consume();
      const name = consume();

      if (name.type !== "identifier") {
        throw new TXError("Expected a variable name.", name);
      }

      let declaredType = null;

      if (check(":")) {
        consume();

        const typeToken = consume();

        if (typeToken.type !== "identifier") {
          throw new TXError("Expected a type name.", typeToken);
        }

        declaredType = typeToken.value;
      }

      expect("=");

      const value = parseExpression();
      optionalSemicolon();

      return {
        kind: "declaration",
        constant: keyword.value === "const",
        name: name.value,
        declaredType,
        value,
        token: name
      };
    }

    function parseAssignment() {
      const name = consume();
      expect("=");

      const value = parseExpression();
      optionalSemicolon();

      return {
        kind: "assignment",
        name: name.value,
        value,
        token: name
      };
    }

    function parseConsoleLog() {
      const token = consume();
      expect(".");
      expect("log");
      expect("(");

      const args = [];

      if (!check(")")) {
        do {
          args.push(parseExpression());

          if (!check(",")) break;
          consume();
        } while (true);
      }

      expect(")");
      optionalSemicolon();

      return {
        kind: "log",
        args,
        token
      };
    }

    // Expression precedence:
    // equality -> comparison -> addition -> multiplication -> unary -> primary

    function parseExpression() {
      return parseEquality();
    }

    function parseEquality() {
      let left = parseComparison();

      while (check("==") || check("!=")) {
        const operator = consume();
        const right = parseComparison();

        left = {
          kind: "binary",
          operator: operator.value,
          left,
          right,
          token: operator
        };
      }

      return left;
    }

    function parseComparison() {
      let left = parseAddition();

      while (["<", ">", "<=", ">="].includes(current().value)) {
        const operator = consume();
        const right = parseAddition();

        left = {
          kind: "binary",
          operator: operator.value,
          left,
          right,
          token: operator
        };
      }

      return left;
    }

    function parseAddition() {
      let left = parseMultiplication();

      while (check("+") || check("-")) {
        const operator = consume();
        const right = parseMultiplication();

        left = {
          kind: "binary",
          operator: operator.value,
          left,
          right,
          token: operator
        };
      }

      return left;
    }

    function parseMultiplication() {
      let left = parseUnary();

      while (["*", "/", "%"].includes(current().value)) {
        const operator = consume();
        const right = parseUnary();

        left = {
          kind: "binary",
          operator: operator.value,
          left,
          right,
          token: operator
        };
      }

      return left;
    }

    function parseUnary() {
      if (check("-") || check("!")) {
        const operator = consume();

        return {
          kind: "unary",
          operator: operator.value,
          value: parseUnary(),
          token: operator
        };
      }

      return parsePrimary();
    }

    function parsePrimary() {
      const token = current();

      if (token.type === "number" || token.type === "string") {
        consume();
        return {
          kind: "literal",
          value: token.value,
          token
        };
      }

      if (token.type === "identifier") {
        consume();

        if (token.value === "true" || token.value === "false") {
          return {
            kind: "literal",
            value: token.value === "true",
            token
          };
        }

        if (token.value === "null") {
          return {
            kind: "literal",
            value: null,
            token
          };
        }

        return {
          kind: "variable",
          name: token.value,
          token
        };
      }

      if (check("(")) {
        consume();
        const expression = parseExpression();
        expect(")");
        return expression;
      }

      throw new TXError(
        `Unexpected expression '${token.value || "end of file"}'.`,
        token
      );
    }

    return parseProgram();
  }

  // ----------------------------------
  // 3. RUNTIME
  // ----------------------------------

  function getType(value) {
    if (value === null) return "null";
    if (value === undefined) return "undefined";
    if (Array.isArray(value)) return "object";
    return typeof value;
  }

  const VALID_TYPES = [
    "string",
    "number",
    "boolean",
    "any",
    "unknown",
    "null",
    "undefined",
    "object"
  ];

  function checkType(value, expected, token) {
    if (!expected) return;

    if (!VALID_TYPES.includes(expected)) {
      throw new TXError(
        `Unknown TX type '${expected}'.`,
        token
      );
    }

    if (expected === "any" || expected === "unknown") return;

    const actual = getType(value);

    if (actual !== expected) {
      throw new TXError(
        `Expected '${expected}', received '${actual}'.`,
        token
      );
    }
  }

  function executeStatement(statement, variables, output) {
    if (statement.kind === "declaration") {
      if (Object.prototype.hasOwnProperty.call(
        variables,
        statement.name
      )) {
        throw new TXError(
          `Variable '${statement.name}' is already declared.`,
          statement.token
        );
      }

      const value = evaluate(statement.value, variables);

      checkType(value, statement.declaredType, statement.token);

      const inferredType = statement.declaredType ||
        getType(value);

      variables[statement.name] = {
        value,
        constant: statement.constant,
        type: inferredType
      };

      return;
    }

    if (statement.kind === "assignment") {
      const variable = variables[statement.name];

      if (!variable) {
        throw new TXError(
          `Variable '${statement.name}' is not defined.`,
          statement.token
        );
      }

      if (variable.constant) {
        throw new TXError(
          `Cannot reassign constant '${statement.name}'.`,
          statement.token
        );
      }

      const value = evaluate(statement.value, variables);

      checkType(value, variable.type, statement.token);

      variable.value = value;
      return;
    }

    if (statement.kind === "log") {
      const values = statement.args.map(
        argument => evaluate(argument, variables)
      );

      output.push(values.map(value =>
        value === null ? "null" : String(value)
      ).join(" "));

      return;
    }
  }

  function evaluate(expression, variables) {
    if (expression.kind === "literal") {
      return expression.value;
    }

    if (expression.kind === "variable") {
      const variable = variables[expression.name];

      if (!variable) {
        throw new TXError(
          `Variable '${expression.name}' is not defined.`,
          expression.token
        );
      }

      return variable.value;
    }

    if (expression.kind === "unary") {
      const value = evaluate(expression.value, variables);

      if (expression.operator === "-") {
        if (typeof value !== "number") {
          throw new TXError(
            "Unary '-' requires a number.",
            expression.token
          );
        }
        return -value;
      }

      if (expression.operator === "!") {
        if (typeof value !== "boolean") {
          throw new TXError(
            "Unary '!' requires a boolean.",
            expression.token
          );
        }
        return !value;
      }
    }

    if (expression.kind === "binary") {
      const left = evaluate(expression.left, variables);
      const right = evaluate(expression.right, variables);
      const operator = expression.operator;

      if (operator === "==") return left === right;
      if (operator === "!=") return left !== right;

      if (operator === "+") {
        if (typeof left === "string" && typeof right === "string") {
          return left + right;
        }

        if (typeof left === "number" && typeof right === "number") {
          return left + right;
        }

        throw new TXError(
          "Operator '+' requires two numbers or two strings.",
          expression.token
        );
      }

      if (["-", "*", "/", "%", "<", ">", "<=", ">="].includes(operator)) {
        if (typeof left !== "number" || typeof right !== "number") {
          throw new TXError(
            `Operator '${operator}' requires two numbers.`,
            expression.token
          );
        }

        switch (operator) {
          case "-": return left - right;
          case "*": return left * right;

          case "/":
            if (right === 0) {
              throw new TXError("Division by zero.", expression.token);
            }
            return left / right;

          case "%":
            if (right === 0) {
              throw new TXError("Division by zero.", expression.token);
            }
            return left % right;

          case "<": return left < right;
          case ">": return left > right;
          case "<=": return left <= right;
          case ">=": return left >= right;
        }
      }
    }

    throw new TXError(
      "Unsupported expression.",
      expression.token
    );
  }

  // ----------------------------------
  // 4. PUBLIC API
  // ----------------------------------

  function run(source) {
    const variables = Object.create(null);
    const output = [];

    try {
      if (typeof source !== "string") {
        throw new TXError(
          "TX source must be a string.",
          { line: 1, column: 1 }
        );
      }

      const tokens = tokenize(source);
      const program = parse(tokens);

      for (const statement of program) {
        executeStatement(statement, variables, output);
      }

      const resultVariables = {};

      for (const name of Object.keys(variables)) {
        resultVariables[name] = variables[name].value;
      }

      return {
        success: true,
        version: VERSION,
        output,
        variables: resultVariables,
        diagnostics: []
      };

    } catch (error) {
      return {
        success: false,
        version: VERSION,
        output,
        variables: {},
        diagnostics: [{
          message: error.message,
          line: error.line || 1,
          column: error.column || 1,
          severity: "error"
        }]
      };
    }
  }

  return {
    version: VERSION,
    run
  };
})();

// Node.js support
if (typeof module !== "undefined" && module.exports) {
  module.exports = TXInterpreter;
}

// Browser support
if (typeof globalThis !== "undefined") {
  globalThis.TXInterpreter = TXInterpreter;
}
