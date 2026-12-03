# Skeleton of the AWS footprint. Each block is the shape we deploy; sizes and the ECS services are
# filled in as phases land (see README "Production on AWS").
#
#   VPC (3 AZ, private subnets for compute and data)
#   RDS PostgreSQL 16 · ElastiCache Redis 7 · S3 (source, media) + CloudFront (signed URLs)
#   KMS key for envelope encryption of content keys and webhook secrets
#   ECR repositories · ECS Fargate (web, license, worker-default, beat) · EC2 spot ASG (worker-media)

locals {
  name = "${var.project}-${var.environment}"
}

data "aws_availability_zones" "available" {}

module "vpc" {
  source  = "terraform-aws-modules/vpc/aws"
  version = "~> 5.16"

  name = local.name
  cidr = var.vpc_cidr
  azs  = slice(data.aws_availability_zones.available.names, 0, 3)

  public_subnets   = [for i in range(3) : cidrsubnet(var.vpc_cidr, 8, i)]
  private_subnets  = [for i in range(3) : cidrsubnet(var.vpc_cidr, 8, i + 10)]
  database_subnets = [for i in range(3) : cidrsubnet(var.vpc_cidr, 8, i + 20)]

  enable_nat_gateway = true
  single_nat_gateway = var.environment != "prod"
}

# ------------------------------------------------------------------ encryption
resource "aws_kms_key" "app" {
  description             = "${local.name} envelope encryption (content keys, webhook secrets)"
  enable_key_rotation     = true
  deletion_window_in_days = 30
}

resource "aws_kms_alias" "app" {
  name          = "alias/${local.name}"
  target_key_id = aws_kms_key.app.key_id
}

# ------------------------------------------------------------------ storage
resource "aws_s3_bucket" "source" {
  bucket = "${local.name}-source"
}

resource "aws_s3_bucket" "media" {
  bucket = "${local.name}-media"
}

resource "aws_s3_bucket_public_access_block" "all" {
  for_each = { source = aws_s3_bucket.source.id, media = aws_s3_bucket.media.id }

  bucket                  = each.value
  block_public_acls       = true
  block_public_policy     = true
  ignore_public_acls      = true
  restrict_public_buckets = true
}

resource "aws_s3_bucket_server_side_encryption_configuration" "all" {
  for_each = { source = aws_s3_bucket.source.id, media = aws_s3_bucket.media.id }

  bucket = each.value
  rule {
    apply_server_side_encryption_by_default {
      sse_algorithm     = "aws:kms"
      kms_master_key_id = aws_kms_key.app.arn
    }
  }
}

resource "aws_s3_bucket_lifecycle_configuration" "source" {
  bucket = aws_s3_bucket.source.id
  rule {
    id     = "abort-incomplete-multipart"
    status = "Enabled"
    filter {}
    abort_incomplete_multipart_upload {
      days_after_initiation = 2
    }
  }
}

# ------------------------------------------------------------------ data stores
module "db" {
  source  = "terraform-aws-modules/rds/aws"
  version = "~> 6.10"

  identifier           = local.name
  engine               = "postgres"
  engine_version       = "16"
  family               = "postgres16"
  major_engine_version = "16"
  instance_class       = var.db_instance_class
  allocated_storage    = 50
  db_name              = "vaultstream"
  username             = "vaultstream"
  port                 = 5432

  manage_master_user_password = true
  multi_az                    = var.environment == "prod"
  db_subnet_group_name        = module.vpc.database_subnet_group_name
  storage_encrypted           = true
  kms_key_id                  = aws_kms_key.app.arn
  deletion_protection         = var.environment == "prod"
  backup_retention_period     = 14
}

resource "aws_elasticache_subnet_group" "redis" {
  name       = local.name
  subnet_ids = module.vpc.private_subnets
}

resource "aws_elasticache_replication_group" "redis" {
  replication_group_id       = local.name
  description                = "${local.name} cache, Celery broker, Channels layer"
  engine                     = "redis"
  engine_version             = "7.1"
  node_type                  = var.redis_node_type
  num_cache_clusters         = var.environment == "prod" ? 2 : 1
  automatic_failover_enabled = var.environment == "prod"
  subnet_group_name          = aws_elasticache_subnet_group.redis.name
  at_rest_encryption_enabled = true
  transit_encryption_enabled = true
}

# ------------------------------------------------------------------ images
resource "aws_ecr_repository" "images" {
  for_each             = toset(["web", "worker-media", "dashboard", "player"])
  name                 = "${var.project}/${each.key}"
  image_tag_mutability = "IMMUTABLE"

  image_scanning_configuration {
    scan_on_push = true
  }
}

# ------------------------------------------------------------------ compute (filled in per phase)
# resource "aws_ecs_cluster" "main" { ... }
# module "ecs_service_web"      { ... }   # gunicorn + uvicorn workers, ALB target /readyz
# module "ecs_service_license"  { ... }   # separate service + target group, own scaling policy
# module "ecs_service_workers"  { ... }   # Celery default/captions queues, beat (1 task)
# module "media_worker_asg"     { ... }   # c7i spot / g5 GPU, scales on media queue depth
# module "cdn"                  { ... }   # CloudFront in front of the media bucket, signed URLs
