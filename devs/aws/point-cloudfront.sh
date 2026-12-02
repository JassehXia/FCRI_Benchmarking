#!/usr/bin/env bash
# Point CloudFront's app origin at the running Fargate task. There is no load balancer, so the task's
# public address changes on every deploy: run this after each one (the deploy workflow does).
# Usage: CF_ID=<distribution id> bash devs/aws/point-cloudfront.sh   (uses AWS_PROFILE / AWS_REGION)
set -euo pipefail
APP=${APP:-fcri-benchmarking}
: "${CF_ID:?set CF_ID to the CloudFront distribution id}"

TASK=$(aws ecs list-tasks --cluster "$APP" --service-name "$APP" --desired-status RUNNING \
  --query 'taskArns[0]' --output text)
[ "$TASK" != "None" ] || { echo "no running task" >&2; exit 1; }
ENI=$(aws ecs describe-tasks --cluster "$APP" --tasks "$TASK" \
  --query "tasks[0].attachments[0].details[?name=='networkInterfaceId'].value | [0]" --output text)
HOST=$(aws ec2 describe-network-interfaces --network-interface-ids "$ENI" \
  --query 'NetworkInterfaces[0].Association.PublicDnsName' --output text)

# The app origin is the one on port 8000 (Phase 2 adds an S3 origin for /media, which this leaves alone).
OLD=$(aws cloudfront get-distribution-config --id "$CF_ID" \
  --query 'DistributionConfig.Origins.Items[?CustomOriginConfig.HTTPPort==`8000`].DomainName | [0]' --output text)
if [ "$OLD" = "$HOST" ]; then echo "CloudFront already points at $HOST"; exit 0; fi

ETAG=$(aws cloudfront get-distribution-config --id "$CF_ID" --query ETag --output text)
# Relative path on purpose: the Windows AWS CLI can't read Git Bash's /tmp.
aws cloudfront get-distribution-config --id "$CF_ID" --query DistributionConfig --output json \
  | sed "s/${OLD//./\\.}/$HOST/g" > cf-config.json
aws cloudfront update-distribution --id "$CF_ID" --if-match "$ETAG" \
  --distribution-config file://cf-config.json --query 'Distribution.Status' --output text
rm -f cf-config.json
echo "CloudFront: $OLD -> $HOST (live in a few minutes)"
