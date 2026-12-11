# 前端构建阶段
FROM node:22.22.0 AS frontend

WORKDIR /app/front
COPY front/package.json front/package-lock.json ./
RUN npm ci --no-audit --no-fund
COPY front/ ./
RUN npm run build

# 后端构建阶段
FROM rockylinux/rockylinux:10.3 AS builder

RUN dnf update -y && dnf install -y gcc gcc-c++ wget unzip

WORKDIR /app

RUN wget https://golang.google.cn/dl/go1.27.4.linux-amd64.tar.gz && \
    rm -rf /usr/local/go && \
    tar -C /usr/local -xzf go1.27.4.linux-amd64.tar.gz

ENV PATH=/usr/local/go/bin:$PATH
RUN go env -w GOPROXY=https://goproxy.cn,direct

COPY . .
RUN CGO_ENABLED=1 go build -ldflags "-w -s" -o minrag .

# 使用前端构建产物覆盖
COPY --from=frontend /app/minragdatadir/front ./minragdatadir/front

# MarkItDown 构建阶段(可选 Office 转换)
FROM python:3.12.16 AS markitdown

WORKDIR /app
RUN apt-get update && apt-get install -y git
RUN git clone https://gitee.com/minrag/markitdown.git /app/markitdown && \
    cd /app/markitdown && \
    git checkout c57a934fb7cd9852afa04cadd9d4180f68738756 && \
    pip install PyInstaller && \
    pip install -e 'packages/markitdown[all]' && \
    python3 build.py

# 运行阶段
FROM rockylinux/rockylinux:10.3

RUN dnf update -y

WORKDIR /app

COPY --from=builder /app/minrag .
COPY --from=builder /app/minragdatadir ./minragdatadir/
COPY --from=markitdown /app/markitdown/dist/markitdown ./minragdatadir/markitdown/

# 暴露端口
EXPOSE 738

# 设置数据卷
VOLUME ["/app/minragdatadir"]

# 启动命令
CMD ["./minrag"]
