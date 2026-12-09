
"use strict";

/*
 * TX Programming Language
 * Compiler v0.2.0
 *
 * TX -> TypeScript
 *
 * Supported syntax matches TX Interpreter v0.1.0:
 * - let and const
 * - Type annotations
 * - Variable assignments
 * - console.log()
 * - Numbers, strings, booleans, null
 * - Arithmetic and comparison expressions
 * - Comments
 */

const TXCompiler = (() => {
  const VERSION = "0.2.0";

  const TYPES = [
    "string",
    "number",
    "boolean",
    "any",
    "unknown",
    "null",
    "undefined",
    "object"
  ];

  class TXError extends Error {
    constructor(message, token) {
      super(message);
      this.name = "TXError";
      this.line = token?.line || 1;
      this.column = token?.column || 1;
    }
  }

  function diagnostic(message, line, column) {
    return {
      message,
      line,
      column,
      severity: "error"
    };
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

    function add(type, value, startLine, startColumn) {
      tokens.push({
        type,
        value,
        line: startLine,
        column: startColumn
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
          throw new TXError("Unclosed block comment.", {
            line: startLine,
            column: startColumn
          });
        }

        continue;
      }

      // Identifiers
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
          throw new TXError("Invalid number.", {
            line: startLine,
            column: startColumn
          });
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
            throw new TXError("Unexpected newline inside string.", {
              line: startLine,
              column: startColumn
            });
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
          throw new TXError("Unclosed string.", {
            line: startLine,
            column: startColumn
          });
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

      // Single-character tokens
      if ("+-*/%=(){}:;,.<>!".includes(char)) {
        advance();

        const type = "+-*/%=<>!".includes(char)
          ? "operator"
          : "punctuation";

        add(type, char, startLine, startColumn);
        continue;
      }

      throw new TXError(`Unexpected character '${char}'.`, {
        line: startLine,
        column: startColumn
      });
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
        tokens[position + 1]?.value === "="
      ) {
        return parseAssignment();
      }

      throw new TXError(
        `Unexpected statement '${current().value || "end of file"}'.`,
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

        if (!TYPES.includes(declaredType)) {
          throw new TXError(
            `Unknown TX type '${declaredType}'.`,
            typeToken
          );
        }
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
        while (true) {
          args.push(parseExpression());

          if (!check(",")) break;
          consume();
        }
      }

      expect(")");
      optionalSemicolon();

      return {
        kind: "log",
        args,
        token
      };
    }

    // Expression grammar with operator precedence.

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
  // 3. BASIC TYPE CHECKING
  // ----------------------------------

  function inferType(expression, variables) {
    if (expression.kind === "literal") {
      if (expression.value === null) return "null";
      return typeof expression.value;
    }

    if (expression.kind === "variable") {
      const variable = variables[expression.name];

      if (!variable) {
        throw new TXError(
          `Variable '${expression.name}' is not defined.`,
          expression.token
        );
      }

      return variable.type;
    }

    if (expression.kind === "unary") {
      const type = inferType(expression.value, variables);

      if (expression.operator === "-" && type !== "number" && type !== "any" && type !== "unknown") {
        throw new TXError("Unary '-' requires a number.", expression.token);
      }

      if (expression.operator === "!" && type !== "boolean" && type !== "any" && type !== "unknown") {
        throw new TXError("Unary '!' requires a boolean.", expression.token);
      }

      return expression.operator === "!" ? "boolean" : type;
    }

    if (expression.kind === "binary") {
      const left = inferType(expression.left, variables);
      const right = inferType(expression.right, variables);
      const operator = expression.operator;

      if (operator === "==" || operator === "!=") {
        return "boolean";
      }

      if (operator === "+") {
        const compatible =
          (left === "number" && right === "number") ||
          (left === "string" && right === "string") ||
          left === "any" || right === "any" ||
          left === "unknown" || right === "unknown";

        if (!compatible) {
          throw new TXError(
            "Operator '+' requires two numbers or two strings.",
            expression.token
          );
        }

        if (left === "any" || right === "any") return "any";
        if (left === "unknown" || right === "unknown") return "unknown";

        return left;
      }

      if (["-", "*", "/", "%"].includes(operator)) {
        const compatible =
          (left === "number" && right === "number") ||
          left === "any" || right === "any" ||
          left === "unknown" || right === "unknown";

        if (!compatible) {
          throw new TXError(
            `Operator '${operator}' requires two numbers.`,
            expression.token
          );
        }

        if (left === "any" || right === "any") return "any";
        if (left === "unknown" || right === "unknown") return "unknown";

        return "number";
      }

      if (["<", ">", "<=", ">="].includes(operator)) {
        if (
          (left !== "number" || right !== "number") &&
          left !== "any" && right !== "any" &&
          left !== "unknown" && right !== "unknown"
        ) {
          throw new TXError(
            `Operator '${operator}' requires two numbers.`,
            expression.token
          );
        }

        return "boolean";
      }
    }

    throw new TXError("Cannot determine expression type.", expression.token);
  }

  function checkTypes(statements) {
    const variables = Object.create(null);

    for (const statement of statements) {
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

        const actualType = inferType(statement.value, variables);
        const declaredType = statement.declaredType;

        if (
          declaredType &&
          declaredType !== "any" &&
          declaredType !== "unknown" &&
          actualType !== declaredType &&
          actualType !== "any" &&
          actualType !== "unknown"
        ) {
          throw new TXError(
            `Variable '${statement.name}' expects '${declaredType}' but received '${actualType}'.`,
            statement.token
          );
        }

        variables[statement.name] = {
          type: declaredType || actualType,
          constant: statement.constant
        };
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

        const actualType = inferType(statement.value, variables);

        if (
          variable.type !== "any" &&
          variable.type !== "unknown" &&
          actualType !== variable.type &&
          actualType !== "any" &&
          actualType !== "unknown"
        ) {
          throw new TXError(
            `Variable '${statement.name}' expects '${variable.type}' but received '${actualType}'.`,
            statement.token
          );
        }
      }

      if (statement.kind === "log") {
        for (const argument of statement.args) {
          inferType(argument, variables);
        }
      }
    }
  }

  // ----------------------------------
  // 4. PUBLIC COMPILER API
  // ----------------------------------

  function compile(source) {
    if (typeof source !== "string") {
      return {
        success: false,
        version: VERSION,
        typescript: null,
        diagnostics: [
          diagnostic("TX source must be a string.", 1, 1)
        ]
      };
    }

    try {
      const tokens = tokenize(source);
      const ast = parse(tokens);

      checkTypes(ast);

      return {
        success: true,
        version: VERSION,
        typescript: source,
        diagnostics: []
      };
    } catch (error) {
      return {
        success: false,
        version: VERSION,
        typescript: null,
        diagnostics: [
          diagnostic(
            error.message,
            error.line || 1,
            error.column || 1
          )
        ]
      };
    }
  }

  return {
    version: VERSION,
    types: TYPES,
    compile
  };
})();

// Node.js support
if (typeof module !== "undefined" && module.exports) {
  module.exports = TXCompiler;
}

// Browser support
if (typeof globalThis !== "undefined") {
  globalThis.TXCompiler = TXCompiler;
}
