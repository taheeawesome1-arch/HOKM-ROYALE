import { io } from "socket.io-client";

// Uses your live server URL online, and localhost while testing on your PC
const SERVER_URL = import.meta.env.VITE_SERVER_URL || "http://localhost:3001";

export const socket = io(SERVER_URL);