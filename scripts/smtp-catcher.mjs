// 极简 SMTP 收信服务器，仅用于本地验证「真实发信」链路
// node scripts/.smtp-catcher.mjs
import net from 'node:net';
import fs from 'node:fs';

const PORT = Number(process.env.PORT || 2525);
const OUT = 'scripts/.smtp-inbox.txt';

fs.writeFileSync(OUT, '');

const server = net.createServer((socket) => {
  let inData = false;
  let buffer = '';
  let data = '';
  socket.write('220 localhost ESMTP test\r\n');

  socket.on('data', (chunk) => {
    buffer += chunk.toString('utf8');
    let idx;
    while ((idx = buffer.indexOf('\r\n')) >= 0) {
      const line = buffer.slice(0, idx);
      buffer = buffer.slice(idx + 2);

      if (inData) {
        if (line === '.') {
          inData = false;
          fs.appendFileSync(OUT, `--- MAIL ---\n${data}\n`);
          console.log('[catcher] 收到一封邮件，长度', data.length);
          data = '';
          socket.write('250 OK queued\r\n');
        } else {
          data += `${line}\n`;
        }
        continue;
      }

      const cmd = line.toUpperCase();
      if (cmd.startsWith('EHLO')) socket.write('250-localhost\r\n250 OK\r\n');
      else if (cmd.startsWith('HELO')) socket.write('250 localhost\r\n');
      else if (cmd.startsWith('MAIL FROM')) socket.write('250 OK\r\n');
      else if (cmd.startsWith('RCPT TO')) socket.write('250 OK\r\n');
      else if (cmd.startsWith('DATA')) {
        inData = true;
        data = '';
        socket.write('354 End data with <CR><LF>.<CR><LF>\r\n');
      } else if (cmd.startsWith('QUIT')) {
        socket.write('221 Bye\r\n');
        socket.end();
      } else {
        socket.write('250 OK\r\n');
      }
    }
  });

  socket.on('error', () => {});
});

server.listen(PORT, '127.0.0.1', () => console.log(`SMTP catcher listening on 127.0.0.1:${PORT}`));
