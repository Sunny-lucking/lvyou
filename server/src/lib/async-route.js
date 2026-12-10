/** Express 4 不会自动捕获 async 处理器的异常，统一在这里转成 next(err) */
export function asyncRoute(fn) {
  return (req, res, next) => {
    Promise.resolve(fn(req, res, next)).catch(next);
  };
}
