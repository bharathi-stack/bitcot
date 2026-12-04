# set -euo pipefail

# ROOT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
# BACKEND_DIR="$ROOT_DIR/Backend-deployment"
# FRONTEND_DIR="$ROOT_DIR/Frontend-deployment"
# TEMPLATES_DIR="$BACKEND_DIR/templates"
# LAMBDA_DIR="$BACKEND_DIR/lambda"
# SERVER_DIR="$BACKEND_DIR/graphql-server"
# REACT_DIR="$FRONTEND_DIR/react-app"

# # ----------------------------------------------------------------------------
# # 1. Load environment variables (.env locally; in GitHub Actions they already
# #    exist in the environment, so a missing .env file is fine)
# # ----------------------------------------------------------------------------
# ENV_FILE="${ENV_FILE:-$ROOT_DIR/.env}"
# if [[ -f "$ENV_FILE" ]]; then
#   set -a
#   # shellcheck disable=SC1090
#   source "$ENV_FILE"
#   set +a
# fi

# AWS_REGION="${AWS_REGION:-ap-south-1}"
# PROJECT_NAME="${PROJECT_NAME:-tst-graphql}"
# ENVIRONMENT="${ENVIRONMENT:-dev}"
# DB_NAME="${DB_NAME:-employees}"
# DB_USERNAME="${DB_USERNAME:-dbadmin}"
# DB_INSTANCE_CLASS="${DB_INSTANCE_CLASS:-db.t3.micro}"
# ENABLE_READ_REPLICA="${ENABLE_READ_REPLICA:-false}"
# ECS_DESIRED_COUNT="${ECS_DESIRED_COUNT:-1}"
# ECS_MAX_COUNT="${ECS_MAX_COUNT:-4}"
# LAMBDA_RESERVED_CONCURRENCY="${LAMBDA_RESERVED_CONCURRENCY:--1}"
# ALLOWED_ORIGIN="${ALLOWED_ORIGIN:-*}"
# DOMAIN_NAME="${DOMAIN_NAME:-}"
# CERTIFICATE_ARN="${CERTIFICATE_ARN:-}"
# ALERT_EMAIL="${ALERT_EMAIL:--bharathiramachandiran2001@gmail.com}"

# export AWS_REGION AWS_DEFAULT_REGION="$AWS_REGION"
# if [[ -n "${AWS_PROFILE:-}" ]]; then export AWS_PROFILE; else unset AWS_PROFILE; fi

# PREFIX="${PROJECT_NAME}-${ENVIRONMENT}"
# STACK_NETWORK="${PREFIX}-network"
# STACK_DB="${PREFIX}-database"
# STACK_ECR="${PREFIX}-ecr"
# STACK_ECS="${PREFIX}-ecs"
# STACK_LAMBDA="${PREFIX}-lambda"
# STACK_MONITORING="${PREFIX}-monitoring"
# STACK_FRONTEND="${PREFIX}-frontend"

# # ----------------------------------------------------------------------------
# # 2. Helpers
# # ----------------------------------------------------------------------------
# log() { printf '\n\033[1;34m==> %s\033[0m\n' "$*"; }
# die() { printf '\033[1;31mERROR: %s\033[0m\n' "$*" >&2; exit 1; }
# need() { command -v "$1" >/dev/null 2>&1 || die "'$1' is required but not installed"; }

# stack_exists() {
#   aws cloudformation describe-stacks --stack-name "$1" >/dev/null 2>&1
# }

# # Read one output value of a stack
# output() {
#   aws cloudformation describe-stacks --stack-name "$1" \
#     --query "Stacks[0].Outputs[?OutputKey=='$2'].OutputValue | [0]" --output text
# }

# # A stack whose FIRST creation failed stays in ROLLBACK_COMPLETE and cannot be
# # updated - delete it so the retry starts clean.
# clean_failed_stack() {
#   local status
#   status=$(aws cloudformation describe-stacks --stack-name "$1" \
#     --query 'Stacks[0].StackStatus' --output text 2>/dev/null || true)
#   if [[ "$status" == "ROLLBACK_COMPLETE" ]]; then
#     log "Stack $1 is ROLLBACK_COMPLETE (failed first create) - deleting before retry"
#     aws cloudformation delete-stack --stack-name "$1"
#     aws cloudformation wait stack-delete-complete --stack-name "$1"
#   fi
# }

# # Deploy a plain CloudFormation template. Failed updates roll back automatically.
# deploy_cfn() {
#   local stack=$1 template=$2
#   shift 2
#   clean_failed_stack "$stack"
#   aws cloudformation deploy \
#       --stack-name "$stack" \
#       --template-file "$template" \
#       --capabilities CAPABILITY_IAM \
#       --no-fail-on-empty-changeset \
#       --tags "Project=$PROJECT_NAME" "Environment=$ENVIRONMENT" \
#       --parameter-overrides "$@"

#   status=$?

#   if [ $status -ne 0 ]; then
#       echo "Checking actual CloudFormation status..."

#       aws cloudformation describe-stacks \
#           --stack-name "$stack" \
#           --query "Stacks[0].StackStatus" \
#           --output text
#   fi

#   return $status
# }

# delete_stack() {
#   if stack_exists "$1"; then
#     log "Deleting $1"
#     aws cloudformation delete-stack --stack-name "$1"
#     aws cloudformation wait stack-delete-complete --stack-name "$1"
#   else
#     echo "Stack $1 not found - skipping"
#   fi
# }

# empty_bucket() { # removes all object versions + delete markers (bucket is versioned)
#   local bucket=$1 kind key ver
#   for kind in Versions DeleteMarkers; do
#     aws s3api list-object-versions --bucket "$bucket" \
#       --query "${kind}[].[Key,VersionId]" --output text |
#       while IFS=$'\t' read -r key ver; do
#         [[ -z "$key" || "$key" == "None" ]] && continue
#         aws s3api delete-object --bucket "$bucket" --key "$key" --version-id "$ver" >/dev/null
#       done
#   done
# }

# preflight() {
#   need aws
#   aws sts get-caller-identity >/dev/null 2>&1 \
#     || die "AWS credentials not working. Run 'aws configure' or set them in .env"
#   ACCOUNT_ID=$(aws sts get-caller-identity --query Account --output text)
#   echo "Account: $ACCOUNT_ID | Region: $AWS_REGION | Prefix: $PREFIX"
# }

# # ----------------------------------------------------------------------------
# # 3. Steps
# # ----------------------------------------------------------------------------
# deploy_network() {
#   log "1/8 Network"
#   deploy_cfn "$STACK_NETWORK" "$TEMPLATES_DIR/01-network.yaml" \
#     ProjectName="$PREFIX"
# }

# deploy_database() {
#   log "2/8 Database (RDS takes ~10 minutes the first time)"
#   deploy_cfn "$STACK_DB" "$TEMPLATES_DIR/02-database.yaml" \
#     ProjectName="$PREFIX" \
#     PrivateSubnetIds="$(output "$STACK_NETWORK" PrivateSubnetIds)" \
#     DbSecurityGroupId="$(output "$STACK_NETWORK" DbSecurityGroupId)" \
#     DBName="$DB_NAME" \
#     DBUsername="$DB_USERNAME" \
#     InstanceClass="$DB_INSTANCE_CLASS" \
#     EnableReadReplica="$ENABLE_READ_REPLICA"
# }

# deploy_ecr() {
#   log "3/8 ECR repository"
#   deploy_cfn "$STACK_ECR" "$TEMPLATES_DIR/03-ecr.yaml" ProjectName="$PREFIX"
# }

# build_and_push_image() {
#   log "4/8 Build + push GraphQL server image"
#   need docker
#   local repo_uri
#   repo_uri=$(output "$STACK_ECR" RepositoryUri)
#   aws ecr get-login-password | docker login --username AWS --password-stdin "${repo_uri%%/*}"
#   echo "test"
#   IMAGE_TAG="$(git -C "$ROOT_DIR" rev-parse --short HEAD 2>/dev/null || echo local)-$(date +%Y%m%d%H%M%S)"
#   docker build --platform linux/amd64 -t "$repo_uri:$IMAGE_TAG" "$SERVER_DIR"
#   docker push "$repo_uri:$IMAGE_TAG"
#   echo "$IMAGE_TAG" > "$ROOT_DIR/.last-image-tag"
# }

# deploy_ecs() {
#   log "5/8 ECS Fargate + internal ALB"
#   local tag="${IMAGE_TAG:-}"
#   [[ -z "$tag" && -f "$ROOT_DIR/.last-image-tag" ]] && tag=$(cat "$ROOT_DIR/.last-image-tag")
#   [[ -n "$tag" ]] || die "No image tag known. Run './build.sh image' first."

#   deploy_cfn "$STACK_ECS" "$TEMPLATES_DIR/04-ecs.yaml" \
#     ProjectName="$PREFIX" \
#     VpcId="$(output "$STACK_NETWORK" VpcId)" \
#     PrivateSubnetIds="$(output "$STACK_NETWORK" PrivateSubnetIds)" \
#     AlbSecurityGroupId="$(output "$STACK_NETWORK" AlbSecurityGroupId)" \
#     EcsSecurityGroupId="$(output "$STACK_NETWORK" EcsSecurityGroupId)" \
#     DbSecretArn="$(output "$STACK_DB" DbSecretArn)" \
#     ImageUri="$(output "$STACK_ECR" RepositoryUri):$tag" \
#     DesiredCount="$ECS_DESIRED_COUNT" \
#     MaxCount="$ECS_MAX_COUNT"
# }

# deploy_lambda() {
#   log "6/8 Lambda + API Gateway (SAM)"
#   need sam
#   # need node
#   local alb_dns
#   alb_dns=$(output "$STACK_ECS" InternalAlbDnsName)

#   (cd "$LAMBDA_DIR" && npm install --no-audit --no-fund && sam build --template-file template.yaml)
#   # (cd "$LAMBDA_DIR" && sam build --template-file template.yaml)
#   echo "test"
#   (cd "$LAMBDA_DIR" && sam deploy \
#     --stack-name "$STACK_LAMBDA" \
#     --region "$AWS_REGION" \
#     --resolve-s3 \
#     --capabilities CAPABILITY_IAM \
#     --no-confirm-changeset \
#     --no-fail-on-empty-changeset \
#     --tags "Project=$PROJECT_NAME" "Environment=$ENVIRONMENT" \
#     --parameter-overrides \
#       "ProjectName=$PREFIX" \
#       "Stage=$ENVIRONMENT" \
#       "PrivateSubnet1Id=$(output "$STACK_NETWORK" PrivateSubnet1Id)" \
#       "PrivateSubnet2Id=$(output "$STACK_NETWORK" PrivateSubnet2Id)" \
#       "LambdaSecurityGroupId=$(output "$STACK_NETWORK" LambdaSecurityGroupId)" \
#       "DbSecretArn=$(output "$STACK_DB" DbSecretArn)" \
#       "EcsGraphqlUrl=http://$alb_dns" \
#       "AllowedOrigin=$ALLOWED_ORIGIN" \
#       "ReservedConcurrency=$LAMBDA_RESERVED_CONCURRENCY")
# }

# deploy_monitoring() {
#   log "7/8 CloudWatch alarms"
#   [[ -n "$ALERT_EMAIL" ]] || die "Set ALERT_EMAIL in .env"
#   deploy_cfn "$STACK_MONITORING" "$TEMPLATES_DIR/06-monitoring.yaml" \
#     ProjectName="$PREFIX" \
#     AlertEmail="$ALERT_EMAIL" \
#     GraphqlFunctionName="$(output "$STACK_LAMBDA" GraphqlFunctionName)" \
#     EcsClusterName="$(output "$STACK_ECS" ClusterName)" \
#     EcsServiceName="$(output "$STACK_ECS" ServiceName)" \
#     DbInstanceId="$(output "$STACK_DB" DbInstanceId)"
#   echo ">> Check your inbox and CONFIRM the SNS subscription email, or alerts will not arrive."
# }

# deploy_frontend() {
#   log "8/8 Frontend (S3 + CloudFront)"
#   deploy_cfn "$STACK_FRONTEND" "$FRONTEND_DIR/template.yaml" \
#     ProjectName="$PREFIX" \
#     DomainName="$DOMAIN_NAME" \
#     CertificateArn="$CERTIFICATE_ARN"

#   local bucket dist
#   bucket=$(output "$STACK_FRONTEND" BucketName)
#   dist=$(output "$STACK_FRONTEND" DistributionId)

#   aws s3 cp "$FRONTEND_DIR/index.html" "s3://$bucket/index.html" \
#     --cache-control "no-cache" --content-type "text/html"
#   aws cloudfront create-invalidation --distribution-id "$dist" --paths "/index.html" >/dev/null

#   echo "Site: $(output "$STACK_FRONTEND" SiteUrl)"
# }

# show_outputs() {
#   echo "Site URL      : $(output "$STACK_FRONTEND" SiteUrl 2>/dev/null || echo n/a)"
#   echo "GraphQL (HTTP): $(output "$STACK_LAMBDA" HttpApiUrl 2>/dev/null || echo n/a)"
#   echo "WebSocket     : $(output "$STACK_LAMBDA" WebSocketUrl 2>/dev/null || echo n/a)"
#   echo "Internal ALB  : $(output "$STACK_ECS" InternalAlbDnsName 2>/dev/null || echo n/a)  (VPC-only)"
#   echo "DB endpoint   : $(output "$STACK_DB" DbEndpoint 2>/dev/null || echo n/a)  (private)"
# }

# destroy_all() {
#   read -r -p "This DELETES every '$PREFIX' resource. Type the environment name ($ENVIRONMENT) to confirm: " answer
#   [[ "$answer" == "$ENVIRONMENT" ]] || die "Cancelled"

#   if stack_exists "$STACK_FRONTEND"; then
#     empty_bucket "$(output "$STACK_FRONTEND" BucketName)"
#   fi
#   delete_stack "$STACK_FRONTEND"
#   delete_stack "$STACK_MONITORING"
#   delete_stack "$STACK_LAMBDA"
#   delete_stack "$STACK_ECS"
#   delete_stack "$STACK_ECR"
#   delete_stack "$STACK_DB"
#   delete_stack "$STACK_NETWORK"
#   log "Done. (SAM's artifact bucket 'aws-sam-cli-managed-default' is shared and left in place.)"
# }

# # ----------------------------------------------------------------------------
# # 4. Main
# # ----------------------------------------------------------------------------
# # preflight
# case "${1:-all}" in
#   all)
#     # deploy_network
#     # deploy_database
#     # deploy_ecr
#     # build_and_push_image
#     # deploy_ecs
#     deploy_lambda
#     deploy_monitoring
#     deploy_frontend
#     log "Finished"
#     show_outputs
#     destroy_all
#     ;;
#   network)    deploy_network ;;
#   database)   deploy_database ;;
#   ecr)        deploy_ecr ;;
#   image)      build_and_push_image ;;
#   ecs)        deploy_ecs ;;
#   lambda)     deploy_lambda ;;
#   monitoring) deploy_monitoring ;;
#   frontend)   deploy_frontend ;;
#   outputs)    show_outputs ;;
#   destroy)    destroy_all ;;
#   *) die "Unknown command '$1'. See the header of build.sh" ;;
# esac





#!/usr/bin/env bash
# Usage: ./build.sh [all|network|database|ecr|image|ecs|lambda|monitoring|frontend|outputs|destroy]
set -euo pipefail

ROOT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
BACKEND_DIR="$ROOT_DIR/Backend-deployment"
FRONTEND_DIR="$ROOT_DIR/Frontend-deployment"
TEMPLATES_DIR="$BACKEND_DIR/templates"
LAMBDA_DIR="$BACKEND_DIR/lambda"
SERVER_DIR="$BACKEND_DIR/graphql-server"

# ----------------------------------------------------------------------------
# 1. Load environment variables (.env locally; in GitHub Actions they already
#    exist in the environment, so a missing .env file is fine)
# ----------------------------------------------------------------------------
ENV_FILE="${ENV_FILE:-$ROOT_DIR/.env}"
if [[ -f "$ENV_FILE" ]]; then
  set -a
  # shellcheck disable=SC1090
  source "$ENV_FILE"
  set +a
fi

AWS_REGION="${AWS_REGION:-ap-south-1}"
PROJECT_NAME="${PROJECT_NAME:-tst-graphql}"
ENVIRONMENT="${ENVIRONMENT:-dev}"
DB_NAME="${DB_NAME:-employees}"
DB_USERNAME="${DB_USERNAME:-dbadmin}"
DB_INSTANCE_CLASS="${DB_INSTANCE_CLASS:-db.t3.micro}"
ENABLE_READ_REPLICA="${ENABLE_READ_REPLICA:-false}"
ECS_DESIRED_COUNT="${ECS_DESIRED_COUNT:-1}"
ECS_MAX_COUNT="${ECS_MAX_COUNT:-4}"
ALLOWED_ORIGIN="${ALLOWED_ORIGIN:-*}"
DOMAIN_NAME="${DOMAIN_NAME:-}"
CERTIFICATE_ARN="${CERTIFICATE_ARN:-}"
ALERT_EMAIL="${ALERT_EMAIL:-bharathiramachandiran2001@gmail.com}"

export AWS_REGION AWS_DEFAULT_REGION="$AWS_REGION"
if [[ -n "${AWS_PROFILE:-}" ]]; then export AWS_PROFILE; else unset AWS_PROFILE; fi

PREFIX="${PROJECT_NAME}-${ENVIRONMENT}"
STACK_NETWORK="${PREFIX}-network"
STACK_DB="${PREFIX}-database"
STACK_ECR="${PREFIX}-ecr"
STACK_ECS="${PREFIX}-ecs"
STACK_LAMBDA="${PREFIX}-lambda"
STACK_MONITORING="${PREFIX}-monitoring"
STACK_FRONTEND="${PREFIX}-frontend"

# ----------------------------------------------------------------------------
# 2. Helpers
# ----------------------------------------------------------------------------
log() { printf '\n\033[1;34m==> %s\033[0m\n' "$*"; }
die() { printf '\033[1;31mERROR: %s\033[0m\n' "$*" >&2; exit 1; }
need() { command -v "$1" >/dev/null 2>&1 || die "'$1' is required but not installed"; }

stack_exists() {
  aws cloudformation describe-stacks --stack-name "$1" >/dev/null 2>&1
}

# Read one output value of a stack
output() {
  aws cloudformation describe-stacks --stack-name "$1" \
    --query "Stacks[0].Outputs[?OutputKey=='$2'].OutputValue | [0]" --output text
}

# A stack whose FIRST creation failed stays in ROLLBACK_COMPLETE and cannot be
# updated - delete it so the retry starts clean.
clean_failed_stack() {
  local status
  status=$(aws cloudformation describe-stacks --stack-name "$1" \
    --query 'Stacks[0].StackStatus' --output text 2>/dev/null || true)
  if [[ "$status" == "ROLLBACK_COMPLETE" ]]; then
    log "Stack $1 is ROLLBACK_COMPLETE (failed first create) - deleting before retry"
    aws cloudformation delete-stack --stack-name "$1"
    aws cloudformation wait stack-delete-complete --stack-name "$1"
  fi
}

# Deploy a plain CloudFormation template. Failed updates roll back automatically.
deploy_cfn() {
  local stack=$1 template=$2
  shift 2
  clean_failed_stack "$stack"

  # "if !" is required: with 'set -e' a bare failing command exits the script
  # before any status check can run.
  if ! aws cloudformation deploy \
        --stack-name "$stack" \
        --template-file "$template" \
        --capabilities CAPABILITY_IAM \
        --no-fail-on-empty-changeset \
        --tags "Project=$PROJECT_NAME" "Environment=$ENVIRONMENT" \
        --parameter-overrides "$@"; then
    echo "Deploy of $stack failed. Current stack status:" >&2
    aws cloudformation describe-stacks --stack-name "$stack" \
      --query "Stacks[0].StackStatus" --output text >&2 || true
    return 1
  fi
}

delete_stack() {
  if stack_exists "$1"; then
    log "Deleting $1"
    aws cloudformation delete-stack --stack-name "$1"
    aws cloudformation wait stack-delete-complete --stack-name "$1"
  else
    echo "Stack $1 not found - skipping"
  fi
}

empty_bucket() { # removes all object versions + delete markers (bucket is versioned)
  local bucket=$1 kind key ver
  for kind in Versions DeleteMarkers; do
    aws s3api list-object-versions --bucket "$bucket" \
      --query "${kind}[].[Key,VersionId]" --output text |
      while IFS=$'\t' read -r key ver; do
        [[ -z "$key" || "$key" == "None" ]] && continue
        aws s3api delete-object --bucket "$bucket" --key "$key" --version-id "$ver" >/dev/null
      done
  done
}

preflight() {
  need aws
  aws sts get-caller-identity >/dev/null 2>&1 \
    || die "AWS credentials not working. Run 'aws configure' or set them in .env"
  ACCOUNT_ID=$(aws sts get-caller-identity --query Account --output text)
  echo "Account: $ACCOUNT_ID | Region: $AWS_REGION | Prefix: $PREFIX"
}

# ----------------------------------------------------------------------------
# 3. Steps
# ----------------------------------------------------------------------------
deploy_network() {
  log "1/8 Network"
  deploy_cfn "$STACK_NETWORK" "$TEMPLATES_DIR/01-network.yaml" \
    ProjectName="$PREFIX"
}

deploy_database() {
  log "2/8 Database (RDS takes ~10 minutes the first time)"
  deploy_cfn "$STACK_DB" "$TEMPLATES_DIR/02-database.yaml" \
    ProjectName="$PREFIX" \
    PrivateSubnetIds="$(output "$STACK_NETWORK" PrivateSubnetIds)" \
    DbSecurityGroupId="$(output "$STACK_NETWORK" DbSecurityGroupId)" \
    DBName="$DB_NAME" \
    DBUsername="$DB_USERNAME" \
    InstanceClass="$DB_INSTANCE_CLASS" \
    EnableReadReplica="$ENABLE_READ_REPLICA"
}

deploy_ecr() {
  log "3/8 ECR repository"
  deploy_cfn "$STACK_ECR" "$TEMPLATES_DIR/03-ecr.yaml" ProjectName="$PREFIX"
}

build_and_push_image() {
  log "4/8 Build + push GraphQL server image"
  need docker
  local repo_uri
  repo_uri=$(output "$STACK_ECR" RepositoryUri)
  aws ecr get-login-password | docker login --username AWS --password-stdin "${repo_uri%%/*}"
  IMAGE_TAG="$(git -C "$ROOT_DIR" rev-parse --short HEAD 2>/dev/null || echo local)-$(date +%Y%m%d%H%M%S)"
  docker build --platform linux/amd64 -t "$repo_uri:$IMAGE_TAG" "$SERVER_DIR"
  docker push "$repo_uri:$IMAGE_TAG"
  echo "$IMAGE_TAG" > "$ROOT_DIR/.last-image-tag"
}

deploy_ecs() {
  log "5/8 ECS Fargate + internal ALB"
  local tag="${IMAGE_TAG:-}"
  if [[ -z "$tag" && -f "$ROOT_DIR/.last-image-tag" ]]; then
    tag=$(cat "$ROOT_DIR/.last-image-tag")
  fi
  [[ -n "$tag" ]] || die "No image tag known. Run './build.sh image' first."

  deploy_cfn "$STACK_ECS" "$TEMPLATES_DIR/04-ecs.yaml" \
    ProjectName="$PREFIX" \
    VpcId="$(output "$STACK_NETWORK" VpcId)" \
    PrivateSubnetIds="$(output "$STACK_NETWORK" PrivateSubnetIds)" \
    AlbSecurityGroupId="$(output "$STACK_NETWORK" AlbSecurityGroupId)" \
    EcsSecurityGroupId="$(output "$STACK_NETWORK" EcsSecurityGroupId)" \
    DbSecretArn="$(output "$STACK_DB" DbSecretArn)" \
    ImageUri="$(output "$STACK_ECR" RepositoryUri):$tag" \
    DesiredCount="$ECS_DESIRED_COUNT" \
    MaxCount="$ECS_MAX_COUNT"
}

deploy_lambda() {
  log "6/8 Lambda + API Gateway (SAM)"
  need sam
  need npm
  local alb_dns
  alb_dns=$(output "$STACK_ECS" InternalAlbDnsName)
  [[ -n "$alb_dns" && "$alb_dns" != "None" ]] || die "InternalAlbDnsName not found in $STACK_ECS outputs"

  (cd "$LAMBDA_DIR" && npm install --no-audit --no-fund && sam build --template-file template.yaml)

  (cd "$LAMBDA_DIR" && sam deploy \
    --stack-name "$STACK_LAMBDA" \
    --region "$AWS_REGION" \
    --resolve-s3 \
    --capabilities CAPABILITY_IAM \
    --no-confirm-changeset \
    --no-fail-on-empty-changeset \
    --tags "Project=$PROJECT_NAME" "Environment=$ENVIRONMENT" \
    --parameter-overrides \
      "ProjectName=$PREFIX" \
      "Stage=$ENVIRONMENT" \
      "PrivateSubnet1Id=$(output "$STACK_NETWORK" PrivateSubnet1Id)" \
      "PrivateSubnet2Id=$(output "$STACK_NETWORK" PrivateSubnet2Id)" \
      "LambdaSecurityGroupId=$(output "$STACK_NETWORK" LambdaSecurityGroupId)" \
      "DbSecretArn=$(output "$STACK_DB" DbSecretArn)" \
      "EcsGraphqlUrl=http://$alb_dns" \
      "AllowedOrigin=$ALLOWED_ORIGIN")
}

deploy_monitoring() {
  log "7/8 CloudWatch alarms"
  [[ -n "$ALERT_EMAIL" ]] || die "Set ALERT_EMAIL in .env"
  deploy_cfn "$STACK_MONITORING" "$TEMPLATES_DIR/06-monitoring.yaml" \
    ProjectName="$PREFIX" \
    AlertEmail="$ALERT_EMAIL" \
    GraphqlFunctionName="$(output "$STACK_LAMBDA" GraphqlFunctionName)" \
    EcsClusterName="$(output "$STACK_ECS" ClusterName)" \
    EcsServiceName="$(output "$STACK_ECS" ServiceName)" \
    DbInstanceId="$(output "$STACK_DB" DbInstanceId)"
  echo ">> Check your inbox and CONFIRM the SNS subscription email, or alerts will not arrive."
}

deploy_frontend() {
  log "8/8 Frontend (S3 + CloudFront)"
  deploy_cfn "$STACK_FRONTEND" "$FRONTEND_DIR/template.yaml" \
    ProjectName="$PREFIX" \
    DomainName="$DOMAIN_NAME" \
    CertificateArn="$CERTIFICATE_ARN"

  local bucket dist api_url config_file
  bucket=$(output "$STACK_FRONTEND" BucketName)
  dist=$(output "$STACK_FRONTEND" DistributionId)

  # Read the API URL from the Lambda stack that was just deployed
  api_url=$(output "$STACK_LAMBDA" HttpApiUrl)
  [[ -n "$api_url" && "$api_url" != "None" ]] \
    || die "HttpApiUrl not found in $STACK_LAMBDA outputs - run './build.sh lambda' first"

  # Generate config.js with the real API URL
  config_file=$(mktemp)
  cat > "$config_file" <<EOF
window.APP_CONFIG = {
  API_URL: "$api_url"
};
EOF

  echo "config.js contents:"
  cat "$config_file"

  aws s3 cp "$FRONTEND_DIR/index.html" "s3://$bucket/index.html" \
    --cache-control "no-cache" --content-type "text/html"
  aws s3 cp "$config_file" "s3://$bucket/config.js" \
    --cache-control "no-cache" --content-type "application/javascript"
  rm -f "$config_file"

  aws cloudfront create-invalidation --distribution-id "$dist" \
    --paths "/index.html" "/config.js" >/dev/null

  echo "API : $api_url"
  echo "Site: $(output "$STACK_FRONTEND" SiteUrl)"
}

show_outputs() {
  echo "Site URL      : $(output "$STACK_FRONTEND" SiteUrl 2>/dev/null || echo n/a)"
  echo "GraphQL (HTTP): $(output "$STACK_LAMBDA" HttpApiUrl 2>/dev/null || echo n/a)"
  echo "Internal ALB  : $(output "$STACK_ECS" InternalAlbDnsName 2>/dev/null || echo n/a)  (VPC-only)"
  echo "DB endpoint   : $(output "$STACK_DB" DbEndpoint 2>/dev/null || echo n/a)  (private)"
}

destroy_all() {
  read -r -p "This DELETES every '$PREFIX' resource. Type the environment name ($ENVIRONMENT) to confirm: " answer
  [[ "$answer" == "$ENVIRONMENT" ]] || die "Cancelled"

  if stack_exists "$STACK_FRONTEND"; then
    empty_bucket "$(output "$STACK_FRONTEND" BucketName)"
  fi
  delete_stack "$STACK_FRONTEND"
  delete_stack "$STACK_MONITORING"
  delete_stack "$STACK_LAMBDA"
  delete_stack "$STACK_ECS"
  delete_stack "$STACK_ECR"
  delete_stack "$STACK_DB"
  delete_stack "$STACK_NETWORK"
  log "Done. (SAM's artifact bucket 'aws-sam-cli-managed-default' is shared and left in place.)"
}

# ----------------------------------------------------------------------------
# 4. Main
# ----------------------------------------------------------------------------
preflight
case "${1:-all}" in
  all)
    deploy_network
    deploy_database
    deploy_ecr
    build_and_push_image
    deploy_ecs
    deploy_lambda
    deploy_monitoring
    deploy_frontend
    log "Finished"
    show_outputs
    ;;
  network)    deploy_network ;;
  database)   deploy_database ;;
  ecr)        deploy_ecr ;;
  image)      build_and_push_image ;;
  ecs)        deploy_ecs ;;
  lambda)     deploy_lambda ;;
  monitoring) deploy_monitoring ;;
  frontend)   deploy_frontend ;;
  outputs)    show_outputs ;;
  destroy)    destroy_all ;;
  *) die "Unknown command '${1}'. Usage: ./build.sh [all|network|database|ecr|image|ecs|lambda|monitoring|frontend|outputs|destroy]" ;;
esac