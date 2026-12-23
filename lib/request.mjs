import { request as plain } from "node:http";
import { request as secure } from "node:https";

export function directRequest(address, { method, headers, body, signal }) {
  const url = new URL(address);
  const open = url.protocol === "https:" ? secure : plain;
  const sized = { ...headers, "content-length": Buffer.byteLength(body) };
  return new Promise((resolve, reject) => {
    const outgoing = open(
      url,
      { method, headers: sized, signal, agent: false },
      (response) => {
        resolve({ status: response.statusCode });
        response.destroy();
      },
    );
    outgoing.on("error", reject);
    outgoing.end(body);
  });
}
