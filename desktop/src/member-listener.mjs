export function listenForMemberProver(member, port) {
  return new Promise((resolve, reject) => {
    const listener = member.listen(port, '127.0.0.1', (error) => {
      if (!error) {
        resolve(listener);
      } else if (error.code === 'EADDRINUSE') {
        const message = `Local member prover port ${port} is already in use. Close the other CyberShield Companion or standalone member prover, or the application using that port, then try again.`;
        reject(Object.assign(new Error(message, { cause: error }), { code: error.code }));
      } else {
        reject(error);
      }
    });
  });
}
