FROM node:22-alpine AS frontend
WORKDIR /src
COPY frontend/package*.json ./
RUN npm ci
COPY frontend/ ./
RUN npm run build

FROM golang:1.24-alpine AS backend
WORKDIR /src
COPY backend/go.mod backend/go.sum ./
RUN go mod download
COPY backend/ ./
RUN CGO_ENABLED=0 go build -trimpath -o /build/ ./cmd/api ./cmd/mcp

FROM alpine:3.22
RUN apk add --no-cache ca-certificates tzdata
WORKDIR /app
COPY --from=backend /build/api /app/server
COPY --from=backend /build/mcp /app/mcp
COPY --from=frontend /src/dist /app/web
COPY swagger/openapi.json /app/openapi.json
USER 65534:65534
EXPOSE 8080
ENTRYPOINT ["/app/server", "-addr", "0.0.0.0:8080", "-web", "/app/web", "-spec", "/app/openapi.json"]
